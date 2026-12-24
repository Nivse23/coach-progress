-- Записи тренера: ученики, вес, замеры, тренировки, свои упражнения, описания фото.
-- Сами снимки лежат в KV (PHOTOS). Удалённая запись остаётся пустой пометкой, чтобы удаление дошло до всех устройств.
CREATE TABLE records (
  coach_id   INTEGER NOT NULL,
  store      TEXT    NOT NULL,
  id         TEXT    NOT NULL,
  client_id  TEXT,
  data       TEXT,
  deleted    INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  rev        INTEGER NOT NULL,
  PRIMARY KEY (coach_id, store, id)
);
CREATE UNIQUE INDEX records_rev ON records (coach_id, rev);
CREATE INDEX records_client ON records (coach_id, client_id, rev);

-- Кто из учеников подключён: один Telegram — одна карточка
CREATE TABLE members (
  tg_id      INTEGER PRIMARY KEY,
  coach_id   INTEGER NOT NULL,
  client_id  TEXT    NOT NULL,
  name       TEXT    NOT NULL,
  username   TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE (coach_id, client_id)
);

-- Приглашения: одноразовые, хранится только отпечаток кода
CREATE TABLE invites (
  hash       TEXT    PRIMARY KEY,
  coach_id   INTEGER NOT NULL,
  client_id  TEXT    NOT NULL,
  expires_at INTEGER NOT NULL,
  UNIQUE (coach_id, client_id)
);
