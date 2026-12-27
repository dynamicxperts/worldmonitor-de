type Env = Record<string, string | undefined>;

export const PUBLIC_BY_DESIGN: Set<string>;
export function findPublicSecrets(env: Env): string[];
export function findSecretsInOutput(files: Record<string, string>, env: Env): string[];
export function failOnProblems(problems: string[]): void;
