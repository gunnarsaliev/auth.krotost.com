import * as migration_20261106_114002_baseline from './20261106_114002_baseline';
import * as migration_20261106_114026_app_permissions from './20261106_114026_app_permissions';

export const migrations = [
  {
    up: migration_20261106_114002_baseline.up,
    down: migration_20261106_114002_baseline.down,
    name: '20261106_114002_baseline',
  },
  {
    up: migration_20261106_114026_app_permissions.up,
    down: migration_20261106_114026_app_permissions.down,
    name: '20261106_114026_app_permissions'
  },
];
