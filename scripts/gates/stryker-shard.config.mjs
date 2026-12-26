import base from '../../stryker.config.mjs';
import { literalGlob } from './literal-glob.mjs';

const selected = process.env.STRYKER_SHARD_FILES;

if (!selected) {
  throw new Error('Run this configuration with the shard files in STRYKER_SHARD_FILES.');
}

export default {
  ...base,
  mutate: JSON.parse(selected).map(literalGlob),
  incremental: false,
  thresholds: { ...base.thresholds, break: null },
  reporters: ['clear-text', 'json'],
};
