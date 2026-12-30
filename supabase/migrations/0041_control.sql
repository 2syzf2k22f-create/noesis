-- Control of the PC: buttons on the site (stop, yes, no) and news from the PC, in a lane of their own.
alter table noesis.jobs drop constraint if exists jobs_kind_check;
alter table noesis.jobs add constraint jobs_kind_check check (kind = any (array['apollo','apollo_bg','build','report','research','ship','rollback','stt','pc','pc_bg','pc_watch','focus_track','control']));
