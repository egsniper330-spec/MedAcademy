-- 043_user_mfa.sql: TOTP two-step verification for admin and super admin accounts.
-- secret_enc is AES-256-GCM (key derived from the server secret); recovery codes are stored hashed.
-- Down: DROP TABLE user_mfa_recovery; DROP TABLE user_mfa;
CREATE TABLE IF NOT EXISTS `user_mfa` (
  `user_id`      CHAR(36)     NOT NULL,
  `secret_enc`   VARCHAR(255) NOT NULL,
  `enrolled_at`  DATETIME(6)  DEFAULT NULL,
  `last_counter` BIGINT       NOT NULL DEFAULT 0,
  `created_at`   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  `updated_at`   DATETIME(6)  NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS `user_mfa_recovery` (
  `id`        CHAR(36)    NOT NULL,
  `user_id`   CHAR(36)    NOT NULL,
  `code_hash` CHAR(64)    NOT NULL,
  `used_at`   DATETIME(6) DEFAULT NULL,
  `created_at` DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  PRIMARY KEY (`id`),
  KEY `idx_mfa_recovery_user` (`user_id`, `code_hash`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
