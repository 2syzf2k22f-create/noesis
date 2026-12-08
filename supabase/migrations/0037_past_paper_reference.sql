-- Real AQA past papers as reference material: each question keeps its mark scheme and the examiners' comments.
alter table noesis.questions add column if not exists examiner_report text;
alter table noesis.questions add column if not exists source_key text;
create index if not exists questions_source_key on noesis.questions (source_key);
create index if not exists questions_spec_code on noesis.questions (subject, spec_code);
alter table noesis.sources add column if not exists ref_key text;
create unique index if not exists sources_ref_key on noesis.sources (ref_key) where ref_key is not null;
