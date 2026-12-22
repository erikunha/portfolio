type PreviewNode = {
  type: string;
  name?: string;
  children?: PreviewNode[];
  position?: { start: { offset: number }; end: { offset: number } };
  attributes?: { type: string; name: string; value: string }[];
};

declare function remarkPreviewSource(): (tree: PreviewNode, file: { value: string }) => void;

export default remarkPreviewSource;
