// Just enough of a Kubernetes manifest for the simulator: which object it is (kind, namespace,
// name) and the value of a `key: value` line. Not a YAML parser: scenario manifests are small
// and flat, and the simulator only needs to know what `kubectl apply` would change.

export interface ManifestId {
  kind: string;
  name: string;
  /** from metadata.namespace; absent means the namespace kubectl was given (or default) */
  namespace?: string;
}

const unquote = (v: string): string => {
  const m = /^(["'])(.*)\1$/.exec(v);
  return m ? m[2]! : v;
};

/** kind, metadata.name and metadata.namespace, or null when kind or name is missing. */
export function manifestId(text: string): ManifestId | null {
  const lines = text.split('\n');
  const kind = lines.map((l) => /^kind:[ ]*([A-Za-z]+)[ ]*$/.exec(l)?.[1]).find((k) => k !== undefined);
  const meta = lines.findIndex((l) => /^metadata:[ ]*$/.test(l));
  let name: string | undefined;
  let namespace: string | undefined;
  if (meta >= 0) {
    const block: string[] = [];
    for (const l of lines.slice(meta + 1)) {
      if (l.trim() === '' || l.trimStart().startsWith('#')) continue;
      if (!/^[ ]/.test(l)) break;
      block.push(l);
    }
    const indent = block[0] ? /^[ ]*/.exec(block[0])![0].length : 0;
    for (const l of block) {
      if (/^[ ]*/.exec(l)![0].length !== indent) continue;
      const m = /^[ ]*(name|namespace):[ ]*(\S+)[ ]*$/.exec(l);
      if (m?.[1] === 'name') name = unquote(m[2]!);
      if (m?.[1] === 'namespace') namespace = unquote(m[2]!);
    }
  }
  if (!kind || !name || !/^[a-z0-9][a-z0-9.-]*$/.test(name)) return null;
  return namespace && /^[a-z0-9-]+$/.test(namespace) ? { kind, name, namespace } : { kind, name };
}

/** The cluster's key for an object: "configmap/shop/shop-api-config". */
export const objectKey = (id: ManifestId, defaultNamespace: string): string =>
  `${id.kind.toLowerCase()}/${id.namespace ?? defaultNamespace}/${id.name}`;

/** The resource name kubectl prints for a kind: "deployment.apps", "configmap". */
export function resourceName(kind: string): string {
  const k = kind.toLowerCase();
  const groups: Record<string, string> = {
    deployment: 'apps', statefulset: 'apps', daemonset: 'apps', replicaset: 'apps',
    job: 'batch', cronjob: 'batch',
    ingress: 'networking.k8s.io', networkpolicy: 'networking.k8s.io',
    role: 'rbac.authorization.k8s.io', rolebinding: 'rbac.authorization.k8s.io',
    clusterrole: 'rbac.authorization.k8s.io', clusterrolebinding: 'rbac.authorization.k8s.io',
  };
  return Object.hasOwn(groups, k) ? `${k}.${groups[k]}` : k;
}

/** The value of the first `key: value` line (quotes and a trailing comment removed), or ''. A
 *  dotted key ("limits.memory", "selector.app") looks for each part inside the block of the one
 *  before it: the first `memory:` under the first `limits:`. */
export function manifestValue(text: string, key: string): string {
  const parts = key.split('.');
  const lines = text.split('\n');
  let from = 0;
  let to = lines.length;
  for (let p = 0; p < parts.length; p++) {
    let found = -1;
    for (let i = from; i < to; i++) {
      const l = lines[i]!;
      if (l.trimStart().startsWith('#')) continue;
      const m = /^([ ]*)(?:- )?([A-Za-z0-9_.-]+):[ ]*(.*)$/.exec(l);
      if (!m || m[2] !== parts[p]) continue;
      found = i;
      if (p === parts.length - 1) {
        const raw = m[3]!.trim();
        const q = /^(["'])(.*?)\1/.exec(raw);
        return q ? q[2]! : raw.replace(/[ ]+#.*$/, '').trim();
      }
      // the block under it: the lines indented deeper, up to the next line at its own depth or less
      const depth = m[1]!.length;
      let end = i + 1;
      while (end < to && (lines[end]!.trim() === '' || lines[end]!.trimStart().startsWith('#') || /^[ ]*/.exec(lines[end]!)![0].length > depth)) end++;
      from = i + 1;
      to = end;
      break;
    }
    if (found < 0) return '';
  }
  return '';
}

/** A Kubernetes quantity as a number: bytes for 256Mi, 1Gi, 500M; cores for 500m; NaN when it is none. */
export function parseQuantity(v: string): number {
  const m = /^(\d+(?:\.\d+)?)(Ki|Mi|Gi|Ti|k|K|M|G|T|m)?$/.exec(v.trim());
  if (!m) return Number.NaN;
  const n = Number(m[1]);
  const unit: Record<string, number> = { Ki: 1024, Mi: 1024 ** 2, Gi: 1024 ** 3, Ti: 1024 ** 4, k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, m: 0.001 };
  return m[2] ? n * unit[m[2]]! : n;
}

/** manifestValue read as a quantity; 0 when the key is absent or not a quantity. */
export function manifestQuantity(text: string, key: string): number {
  const q = parseQuantity(manifestValue(text, key));
  return Number.isFinite(q) ? q : 0;
}

/** What apply compares: the text without comment lines, blank lines and trailing spaces. */
export const significant = (text: string): string =>
  text
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l !== '' && !l.trimStart().startsWith('#'))
    .join('\n');
