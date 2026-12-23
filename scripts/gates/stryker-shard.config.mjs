import base from '../../stryker.config.mjs';

const GLOB_METACHARACTER = /[()[\]{}*?,]/g;
const COMMA = ',';
const COMMA_WITHOUT_BRACE_EXPANSION = '[^\u0000-+--\u{10ffff}]';
const selected = process.env.STRYKER_SHARD_FILES;

if (!selected) {
  throw new Error('Run this configuration with the shard files in STRYKER_SHARD_FILES.');
}

export default {
  ...base,
  mutate: JSON.parse(selected).map((file) =>
    file.replace(GLOB_METACHARACTER, (symbol) =>
      symbol === COMMA ? COMMA_WITHOUT_BRACE_EXPANSION : `[${symbol}]`,
    ),
  ),
  incremental: false,
  thresholds: { ...base.thresholds, break: null },
  reporters: ['clear-text', 'json'],
};
