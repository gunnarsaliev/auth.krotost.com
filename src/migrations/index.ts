import * as migration_20261106_114002_baseline from './20261106_114002_baseline';
import * as migration_20261106_114026_app_permissions from './20261106_114026_app_permissions';
import * as migration_20261107_105153_email_verification from './20261107_105153_email_verification';

export const migrations = [
  {
    up: migration_20261106_114002_baseline.up,
    down: migration_20261106_114002_baseline.down,
    name: '20261106_114002_baseline',
  },
  {
    up: migration_20261106_114026_app_permissions.up,
    down: migration_20261106_114026_app_permissions.down,
    name: '20261106_114026_app_permissions',
  },
  {
    up: migration_20261107_105153_email_verification.up,
    down: migration_20261107_105153_email_verification.down,
    name: '20261107_105153_email_verification'
  },
];
