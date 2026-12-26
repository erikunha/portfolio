const MICROTASK_TURNS = 10;

export async function settlesWithoutAnEventLoopTurn(work: Promise<unknown>): Promise<boolean> {
  let settled = false;
  const markSettled = () => {
    settled = true;
  };
  void work.then(markSettled, markSettled);
  for (let turn = 0; turn < MICROTASK_TURNS; turn += 1) await Promise.resolve();
  return settled;
}
