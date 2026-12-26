import {
  strykerValidationSchema,
  strykerPlugins as vitestPlugins,
} from '@stryker-mutator/vitest-runner';
import { OUTSIDE_A_TEST } from '../lib/test-evidence.ts';

interface Problem {
  message?: string;
}

interface Task {
  type: string;
  tasks?: Task[];
  result?: { errors?: Problem[] };
}

interface Runner {
  ctx: { state: { getFiles(): Task[]; errorsSet: Set<Problem> } };
  mutantRun(options: unknown): Promise<{ failureMessage?: string }>;
}

interface RunnerPlugin {
  kind: string;
  name: string;
  factory: ((injector: unknown) => Runner) & { inject?: readonly string[] };
}

const [vitest] = vitestPlugins as unknown as [RunnerPlugin];

const errorsOutsideTests = ({ type, tasks = [], result }: Task): Problem[] => [
  ...(type === 'test' ? [] : (result?.errors ?? [])),
  ...tasks.flatMap(errorsOutsideTests),
];

function measuredRunner(injector: unknown): Runner {
  const runner = vitest.factory(injector);
  const mutantRun = runner.mutantRun.bind(runner);
  runner.mutantRun = async (options) => {
    const result = await mutantRun(options);
    if (result.failureMessage === undefined) return result;
    const { state } = runner.ctx;
    const [error] = [...state.getFiles().flatMap(errorsOutsideTests), ...state.errorsSet];
    if (!error) return result;
    return { ...result, failureMessage: `${OUTSIDE_A_TEST}: ${error.message}` };
  };
  return runner;
}
measuredRunner.inject = vitest.factory.inject;

export { strykerValidationSchema };
export const strykerPlugins = [{ ...vitest, name: 'vitest-measured', factory: measuredRunner }];
