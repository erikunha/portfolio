export const OUTSIDE_A_TEST = 'error outside a test';

const TEST_PATH = /(?:^|\/)(?:__tests__|tests)\/|\.(?:test|spec|e2e|contract|setup)\.[cm]?[jt]sx?$/;

export const isTestPath = (path: string): boolean => TEST_PATH.test(path);
