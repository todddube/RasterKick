/**
 * Kick Assembler built-ins for completion and hover (spec C5/C6), read at runtime from the
 * user's own KickAss.jar (`-asminfo libraries|directives`), so nothing of KickAss is shipped.
 */

export interface CatalogFunction {
  readonly library: string;
  readonly name: string;
  readonly arity: number;
}

export interface CatalogDirective {
  readonly name: string;
  readonly example: string;
  readonly description: string;
}

export interface Catalog {
  readonly constants: readonly { library: string; name: string }[];
  readonly functions: readonly CatalogFunction[];
  readonly directives: readonly CatalogDirective[];
}

/** Parses the `[libraries]` and `[directives]` sections of KickAss asminfo output. */
export function parseCatalog(asminfo: string): Catalog {
  const constants: { library: string; name: string }[] = [];
  const functions: CatalogFunction[] = [];
  const directives: CatalogDirective[] = [];
  let section = '';
  for (const raw of asminfo.split(/\r?\n/)) {
    const line = raw.trim();
    const head = /^\[(\w+)\]$/.exec(line);
    if (head) {
      section = head[1]!;
      continue;
    }
    if (!line || line.startsWith('###')) continue;
    const parts = line.split(';');
    if (section === 'libraries') {
      const [library = '', type, name = '', arity] = parts;
      if (library === '65xxMnemonics' || !name) continue; // we have our own opcode table
      if (type === 'constant') constants.push({ library, name });
      else if (type === 'function') functions.push({ library, name, arity: Number(arity ?? 0) });
    } else if (section === 'directives') {
      const [name = '', example = '', ...rest] = parts;
      if (name.startsWith('.') || name === '*')
        directives.push({ name, example, description: rest.join(';') });
    }
  }
  return { constants, functions, directives };
}

/** Always available, even before the catalog has been read from KickAss.jar. */
export const PREPROCESSOR = [
  '#import',
  '#importonce',
  '#importif',
  '#if',
  '#elif',
  '#else',
  '#endif',
  '#define',
  '#undef',
];

/** Macros from KickAss's autoinclude.asm (described here in our own words). */
export const AUTOINCLUDE_MACROS: readonly { name: string; params: string[]; text: string }[] = [
  { name: 'BasicUpstart', params: ['address'], text: 'A BASIC line `10 SYS address` at $0801.' },
  {
    name: 'BasicUpstart2',
    params: ['address'],
    text: 'Puts `10 SYS address` at $0801 and continues assembling at $0810.',
  },
];

export const KEYWORDS = ['true', 'false', 'var', 'else'];

/** Directive names (no descriptions) for when KickAss.jar could not be asked. */
export const DIRECTIVE_NAMES = [
  '.align',
  '.assert',
  '.asserterror',
  '.break',
  '.by',
  '.byte',
  '.const',
  '.cpu',
  '.define',
  '.disk',
  '.dw',
  '.dword',
  '.encoding',
  '.enum',
  '.error',
  '.errorif',
  '.eval',
  '.file',
  '.filemodify',
  '.filenamespace',
  '.fill',
  '.fillword',
  '.for',
  '.function',
  '.if',
  '.import',
  '.importonce',
  '.label',
  '.lohifill',
  '.macro',
  '.memblock',
  '.modify',
  '.namespace',
  '.pc',
  '.plugin',
  '.print',
  '.printnow',
  '.pseudocommand',
  '.pseudopc',
  '.return',
  '.segment',
  '.segmentdef',
  '.segmentout',
  '.struct',
  '.te',
  '.text',
  '.var',
  '.watch',
  '.while',
  '.wo',
  '.word',
  '.zp',
];
