function walk(node, fn) {
  fn(node);
  if (Array.isArray(node.children)) {
    for (const child of node.children) walk(child, fn);
  }
}

function indentBefore(src, offset) {
  const lead = src.slice(src.lastIndexOf('\n', offset) + 1, offset);
  return /^[ \t]*$/.test(lead) ? lead : '';
}

function dedent(text, indent) {
  return text
    .split('\n')
    .map((line) => (line.startsWith(indent) ? line.slice(indent.length) : line))
    .join('\n');
}

export default function remarkPreviewSource() {
  return (tree, file) => {
    const src = String(file.value);

    walk(tree, (node) => {
      if (node.type !== 'mdxJsxFlowElement' || node.name !== 'Preview') return;
      if (!node.children?.length) return;

      const firstChild = node.children[0];
      const lastChild = node.children[node.children.length - 1];
      if (!firstChild?.position || !lastChild?.position) return;

      const { offset } = firstChild.position.start;
      const childSource = dedent(
        src.slice(offset, lastChild.position.end.offset).trim(),
        indentBefore(src, offset),
      );

      node.attributes.push({
        type: 'mdxJsxAttribute',
        name: 'source',
        value: childSource,
      });
    });
  };
}
