import { lastModifiedOf } from '@/app/_lib/route-last-modified';
import type { ProfilePageJsonLdNode } from '@/content/reading-views';
import { serializeJsonLd } from '@/lib/discovery/json-ld';

const JSON_LD_TYPE = 'application/ld+json';

export function ProfilePageJsonLd({ node, route }: { node: ProfilePageJsonLdNode; route: string }) {
  return (
    <script type={JSON_LD_TYPE}>
      {serializeJsonLd({ ...node, dateModified: lastModifiedOf(route) })}
    </script>
  );
}
