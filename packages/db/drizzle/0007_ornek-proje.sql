-- robot-projesi projesinin görünen adı: Sample Robotics. Yalnızca projects.name değişir;
-- slug, repo_path, görevler ve geçmiş kayıtlar aynı kalır.
UPDATE `projects` SET `name` = 'Sample Robotics' WHERE `slug` = 'robot-projesi';
