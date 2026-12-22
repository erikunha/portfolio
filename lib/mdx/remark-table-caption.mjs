const HEADING_TYPE = 'heading';
const TABLE_TYPE = 'table';
const JSX_HEADING_NAME = /^h[1-6]$/;

function textOf(node) {
  if (typeof node.value === 'string') return node.value;
  if (Array.isArray(node.children)) return node.children.map(textOf).join('');
  return '';
}

function isHeading(node) {
  if (node.type === HEADING_TYPE) return true;
  return node.type === 'mdxJsxFlowElement' && JSX_HEADING_NAME.test(node.name ?? '');
}

function setCaption(node, caption) {
  node.data = {
    ...node.data,
    hProperties: { ...node.data?.hProperties, caption },
  };
}

export default function remarkTableCaption() {
  return (tree) => {
    let caption;
    const visit = (node) => {
      if (isHeading(node)) caption = textOf(node).trim() || caption;
      if (node.type === TABLE_TYPE && caption !== undefined) setCaption(node, caption);
      for (const child of node.children ?? []) visit(child);
    };
    visit(tree);
  };
}
