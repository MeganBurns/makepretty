import { DICTIONARY_VERSION, RAW_COMMANDS } from './generated/commands-data.js';

export type CommandCategory =
  'generating' | 'streaming' | 'transforming' | 'orchestrating' | 'dataset';

export interface SplCommand {
  readonly name: string;
  readonly category: CommandCategory;
  readonly args: readonly string[];
  readonly deprecated?: boolean;
  readonly spl2?: boolean;
  readonly description: string;
}

const COMMANDS: readonly SplCommand[] = RAW_COMMANDS;

const byName = new Map<string, SplCommand>(COMMANDS.map((c) => [c.name, c]));

/** Looks up a command by name, case-insensitively. */
export function getCommand(name: string): SplCommand | undefined {
  return byName.get(name.toLowerCase());
}

/** Whether `name` is a known SPL command, case-insensitively. */
export function isCommand(name: string): boolean {
  return byName.has(name.toLowerCase());
}

const CATEGORIES: readonly CommandCategory[] = [
  'generating',
  'streaming',
  'transforming',
  'orchestrating',
  'dataset',
];

/** Groups every known command by category. Every category key is present, even if empty. */
export function commandsByCategory(): Record<CommandCategory, SplCommand[]> {
  const result = Object.fromEntries(CATEGORIES.map((c) => [c, [] as SplCommand[]])) as Record<
    CommandCategory,
    SplCommand[]
  >;
  for (const command of COMMANDS) {
    result[command.category].push(command);
  }
  return result;
}

export { DICTIONARY_VERSION };
