// En küçük MQTT 3.1.1 istemcisi (QoS 0): Bambu yazıcısının yerel TLS aracısı (8883) için yeterli.
// Soket dışarıdan verilir (tls ya da testte net), böylece protokol ağsız sınanabilir.

function length(n) {
  const out = [];
  do {
    let b = n % 128;
    n = Math.floor(n / 128);
    if (n > 0) b |= 0x80;
    out.push(b);
  } while (n > 0);
  return Buffer.from(out);
}

function text(s) {
  const b = Buffer.from(s, "utf8");
  const l = Buffer.alloc(2);
  l.writeUInt16BE(b.length);
  return Buffer.concat([l, b]);
}

function packet(type, body) {
  return Buffer.concat([Buffer.from([type]), length(body.length), body]);
}

export function connectPacket({ clientId, username, password, keepalive = 60 }) {
  const ka = Buffer.alloc(2);
  ka.writeUInt16BE(keepalive);
  // 0xC2: kullanıcı adı + parola + temiz oturum
  const title = Buffer.concat([text("MQTT"), Buffer.from([4, 0xc2]), ka]);
  return packet(0x10, Buffer.concat([title, text(clientId), text(username), text(password)]));
}

export function subscribePacket(id, topic) {
  const pid = Buffer.alloc(2);
  pid.writeUInt16BE(id);
  return packet(0x82, Buffer.concat([pid, text(topic), Buffer.from([0])]));
}

export function publishPacket(topic, data) {
  return packet(0x30, Buffer.concat([text(topic), Buffer.from(data, "utf8")]));
}

export const PINGREQ = Buffer.from([0xc0, 0]);
export const DISCONNECT = Buffer.from([0xe0, 0]);

/** Akıştan tam paketleri ayıklar; yarım kalanı sonraki parçaya bırakır. */
export function packetSplitter(onPacket) {
  let buffer = Buffer.alloc(0);
  return (part) => {
    buffer = Buffer.concat([buffer, part]);
    for (;;) {
      if (buffer.length < 2) return;
      let multiplier = 1;
      let remaining = 0;
      let i = 1;
      let b;
      do {
        if (i >= buffer.length) return;
        b = buffer[i++];
        remaining += (b & 0x7f) * multiplier;
        multiplier *= 128;
      } while (b & 0x80);
      if (buffer.length < i + remaining) return;
      onPacket(buffer[0], buffer.subarray(i, i + remaining));
      buffer = buffer.subarray(i + remaining);
    }
  };
}

/** PUBLISH gövdesinden konu ve yükü çıkarır. */
export function resolvePublish(flag, body) {
  const l = body.readUInt16BE(0);
  const topic = body.subarray(2, 2 + l).toString("utf8");
  const qos = (flag >> 1) & 3;
  const start = 2 + l + (qos > 0 ? 2 : 0);
  return { topic, data: body.subarray(start).toString("utf8") };
}

/**
 * Bağlanır, konuya abone olur; gelen iletileri onMesaj'a verir.
 * Dönen nesne: yayinla(konu, veri), kapat().
 */
export function mqttConnect(
  socket,
  { clientId, username, password, subscription, onMessage, onError },
) {
  return new Promise((resolve, reject) => {
    let ready = false;
    const ping = setInterval(() => socket.write(PINGREQ), 30_000);
    ping.unref?.();
    const client = {
      publish: (topic, data) => socket.write(publishPacket(topic, data)),
      close: () => {
        clearInterval(ping);
        if (!socket.destroyed) socket.end(DISCONNECT);
      },
    };
    const finish = (e) => {
      clearInterval(ping);
      if (!ready) reject(e);
      else onError?.(e);
    };
    socket.on("error", finish);
    socket.on("close", () => finish(new Error("MQTT bağlantısı kapandı")));
    socket.on(
      "data",
      packetSplitter((b0, body) => {
        const type = b0 >> 4;
        if (type === 2) {
          const code = body[1];
          if (code !== 0) {
            finish(
              new Error(
                code === 4 || code === 5
                  ? "MQTT reddetti: erişim kodu yanlış"
                  : `MQTT reddetti (kod ${code})`,
              ),
            );
            socket.destroy();
            return;
          }
          socket.write(subscribePacket(1, subscription));
        } else if (type === 9) {
          ready = true;
          resolve(client);
        } else if (type === 3) {
          const { topic, data } = resolvePublish(b0 & 0x0f, body);
          onMessage?.(topic, data);
        }
      }),
    );
    socket.write(connectPacket({ clientId, username, password }));
  });
}
