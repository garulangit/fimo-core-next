-- Tema ketiga Aurora: longgarkan CHECK ui_theme.
ALTER TABLE staff DROP CONSTRAINT staff_ui_theme_check;
ALTER TABLE staff ADD CONSTRAINT staff_ui_theme_check CHECK (ui_theme IN (
  '{"style":"classic","background":"mist"}'::jsonb,
  '{"style":"classic","background":"plain"}'::jsonb,
  '{"style":"ux2","background":"mist"}'::jsonb,
  '{"style":"ux2","background":"plain"}'::jsonb,
  '{"style":"aurora","background":"mist"}'::jsonb,
  '{"style":"aurora","background":"plain"}'::jsonb
));
