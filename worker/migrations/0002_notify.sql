-- Сообщения от бота. У ученика выключены, пока сам не включит; у тренера включены, пока не выключит.
CREATE TABLE notify (
  tg_id   INTEGER PRIMARY KEY,
  enabled INTEGER NOT NULL,
  hour    INTEGER NOT NULL DEFAULT 9, -- во сколько напоминать, по местному времени
  tz      TEXT    NOT NULL DEFAULT 'UTC'
);

-- Что уже отправлено — чтобы не прислать дважды
CREATE TABLE notices (
  key TEXT    PRIMARY KEY,
  at  INTEGER NOT NULL
);
