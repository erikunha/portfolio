import type { ProfilePageJsonLdNode } from '@/content/reading-views';
import { serializeJsonLd } from '@/lib/discovery/json-ld';
import { lastModifiedOf } from '@/lib/discovery/route-last-modified';

const JSON_LD_TYPE = 'application/ld+json';
const START_OF_DAY_UTC = 'T00:00:00Z';

export function ProfilePageJsonLd({ node, route }: { node: ProfilePageJsonLdNode; route: string }) {
  const day = lastModifiedOf(route);
  return (
    <script type={JSON_LD_TYPE}>
      {serializeJsonLd({ ...node, dateModified: day && `${day}${START_OF_DAY_UTC}` })}
    </script>
  );
}
