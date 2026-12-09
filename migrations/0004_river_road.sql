ALTER TABLE fellowship ADD COLUMN frontier_unlocked INTEGER NOT NULL DEFAULT 0;
-- Additive shared facilities. Personal saves migrate explicitly on the server.
INSERT INTO projects(id,name,description,required,supplied) VALUES
(4,'Trail markers','Mark peaceful paths between our settlements. +5% expedition and delivery work rate.','{"wood":300,"stone":120,"planks":20}','{"wood":0,"stone":0,"planks":0}'),
(5,'Common toolshed','A shared home for well-made tools. +5% artisan work rate.','{"wood":600,"stone":400,"planks":60,"provisions":30}','{"wood":0,"stone":0,"planks":0,"provisions":0}');
