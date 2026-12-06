import { forwardRef, type TextareaHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className, ...props }, ref) {
  return (
    <textarea
      ref={ref}
      className={cn(
        "rounded-input bg-input placeholder:text-subtle-foreground focus-visible:border-border-strong w-full resize-none border px-3.5 py-2.5 text-[14px] leading-relaxed outline-none",
        className,
      )}
      {...props}
    />
  );
});
