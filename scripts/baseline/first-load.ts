export interface FirstLoadRow {
  route: string;
  chunks: number;
  uncompressedBytes: number;
  gzipBytes: number;
}

export interface GlobalChunks {
  chunks: number;
  gzipBytes: number;
}

const FIELD_SEPARATOR = '\t';
const LINE_BREAK = '\n';
const GLOBAL_LABEL = '[all client chunks]';
const NOT_APPLICABLE = '-';

export function renderFirstLoadJs(rows: readonly FirstLoadRow[], global: GlobalChunks): string {
  const routeLines = [...rows]
    .sort((a, b) => (a.route < b.route ? -1 : 1))
    .map((row) =>
      [row.route, row.chunks, row.uncompressedBytes, row.gzipBytes].join(FIELD_SEPARATOR),
    );
  const globalLine = [GLOBAL_LABEL, global.chunks, NOT_APPLICABLE, global.gzipBytes].join(
    FIELD_SEPARATOR,
  );
  return `${[...routeLines, globalLine].join(LINE_BREAK)}${LINE_BREAK}`;
}
