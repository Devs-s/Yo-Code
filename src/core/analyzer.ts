/**
 * Offline static analysis. Extracts imports, declarations, behavioural signals
 * and statistics from source text for any supported language. Used to build
 * the description when no AI model is available, and as grounding hints for
 * the AI prompt when one is.
 */
import { Family, LanguageSpec } from './languages';
import { lineToken } from './commentStyles';
import { extractRequirements, Requirements } from './requirements';
import { detectDataPlaceholders, detectStubs, StubFinding } from './stubs';
import { baseName, cleanText, indexLines, unique } from './text';

export interface Declaration {
  kind: string;
  name: string;
  /** One-based line number. */
  line: number;
  indent: number;
  /** First sentences of the doc comment or docstring that belongs to this declaration. */
  doc?: string;
  /** Name with its parameter list, for example "load(path, options)". */
  signature?: string;
}

export interface TodoItem {
  line: number;
  tag: string;
  text: string;
}

export interface Facts {
  fileName: string;
  languageName: string;
  family: Family;
  totalLines: number;
  codeLines: number;
  commentLines: number;
  blankLines: number;
  role: string | null;
  leadingDoc: string | null;
  imports: string[];
  declarations: Declaration[];
  signals: string[];
  entryPoint: string | null;
  testCount: number;
  todoCount: number;
  /** Functions that are empty, unimplemented, placeholders or fake successes. */
  stubs: StubFinding[];
  /** Number of function-like declarations found. */
  functionCount: number;
  /** What the file needs from its environment to really work. */
  requirements: Requirements;
  todos: TodoItem[];
  errorHandling: { tries: number; throws: number };
  /** The biggest functions by line span (only those of 30+ lines). */
  longestFunctions: Array<{ name: string; lines: number; line: number }>;
}

interface Rule {
  re: RegExp;
  kind: string | ((m: RegExpExecArray) => string);
  name: (m: RegExpExecArray) => string;
  /** Extra check on the surrounding lines (for example "the next line opens a brace"). */
  confirm?: (lines: string[], index: number) => boolean;
}

const r = (re: RegExp, kind: Rule['kind'], group: number | ((m: RegExpExecArray) => string) = 1): Rule => ({
  re,
  kind,
  name: typeof group === 'number' ? (m) => m[group] ?? '' : group,
});


const NOT_A_METHOD = '(?:return|else|new|await|throw|delete|case|goto|using|yield|typeof|nameof|if|for|while|switch|do|catch|lock|foreach|sizeof|defined|typedef|namespace|static_assert)';

/**
 * A member function defined inside a class or struct: indented, a return type
 * followed by a name and a parameter list, and a body that opens on the same
 * line or on the next one.
 */
const INDENTED_METHOD: Rule = {
  re: new RegExp(
    `^\\s+(?!${NOT_A_METHOD}\\b)(?:(?:public|private|protected|internal|static|virtual|override|abstract|async|sealed|extern|unsafe|new|inline|constexpr|explicit|friend|final|const|readonly|partial)\\s+)*[\\w:<>,.*&~\\[\\]?]+(?:\\s+[\\w:<>,.*&~\\[\\]?]+)*?[\\s*&]+([A-Za-z_~]\\w*)\\s*\\([^;{}]*\\)?\\s*(?:const|noexcept|override|final|volatile|\\s)*(?:throws\\s+[\\w.,\\s]+)?(?:\\{.*)?$`
  ),
  kind: 'method',
  name: (m) => m[1],
  confirm: (lines, index) => {
    const line = lines[index];
    if (/\{/.test(line)) {
      return true;
    }
    if (!/\)\s*(?:const|noexcept|override|final|volatile|\s)*(?:throws\s+[\w.,\s]+)?$/.test(line)) {
      return false;
    }
    for (let j = index + 1; j < Math.min(lines.length, index + 3); j++) {
      const next = lines[j].trim();
      if (next) {
        return next.startsWith('{');
      }
    }
    return false;
  },
};

const MODS_JVM = '(?:(?:public|private|protected|internal|abstract|final|sealed|static|open|data|case|inline|value|annotation|companion|partial|new|override|suspend|operator|infix|tailrec|actual|expect)\\s+)*';

const DECLARATION_RULES: Record<Family, Rule[]> = {
  js: [
    r(/^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/, 'class'),
    r(/^\s*(?:export\s+)?(?:declare\s+)?interface\s+([A-Za-z_$][\w$]*)/, 'interface'),
    r(/^\s*(?:export\s+)?(?:declare\s+)?type\s+([A-Za-z_$][\w$]*)\s*(?:<[^=]*>)?\s*=/, 'type'),
    r(/^\s*(?:export\s+)?(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/, 'enum'),
    r(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/, 'function'),
    r(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+)?=>/, 'function'),
  ],
  py: [
    r(/^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/, 'function', 2),
    r(/^(\s*)class\s+([A-Za-z_]\w*)/, 'class', 2),
  ],
  go: [
    r(/^func\s+\(\s*\w+\s+\*?([\w.]+)(?:\[[^\]]*\])?\s*\)\s*([A-Za-z_]\w*)/, 'method', (m) => `${m[1]}.${m[2]}`),
    r(/^func\s+([A-Za-z_]\w*)/, 'function'),
    r(/^type\s+([A-Za-z_]\w*)(?:\[[^\]]*\])?\s+(struct|interface)\b/, (m) => m[2], 1),
    r(/^type\s+([A-Za-z_]\w*)\s+[^s\s]/, 'type'),
  ],
  rust: [
    r(/^\s*(?:pub(?:\([^)]*\))?\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/, 'function'),
    r(/^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|enum|trait|union)\s+([A-Za-z_]\w*)/, (m) => m[1], 2),
    r(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_]\w*)/, 'module'),
    r(/^\s*impl(?:<[^>]*>)?\s+(?:[\w:<>]+\s+for\s+)?([\w:<>]+)/, 'impl'),
  ],
  jvm: [
    r(new RegExp(`^\\s*${MODS_JVM}(class|interface|enum|record|object|trait|@interface|contract|library)\\s+([A-Za-z_]\\w*)`), (m) => m[1], 2),
    r(new RegExp(`^\\s*${MODS_JVM}fun\\s+(?:<[^>]+>\\s*)?(?:[\\w.<>?]+\\.)?([A-Za-z_]\\w*)\\s*\\(`), 'function'),
    r(new RegExp(`^\\s*${MODS_JVM}def\\s+([A-Za-z_]\\w*)`), 'method'),
    r(/^\s*(?:(?:public|private|protected|static|final|abstract|synchronized|native|default)\s+)+(?:<[^>]+>\s+)?[\w.<>[\],?]+(?:\s+[\w.<>[\],?]+)*?\s+([A-Za-z_]\w*)\s*\([^;{]*\)?\s*(?:throws\s+[\w.,\s]+)?\s*(?:\{.*)?$/, 'method'),
    r(/^\s*function\s+([A-Za-z_]\w*)\s*\(/, 'function'),
    INDENTED_METHOD,
  ],
  csharp: [
    r(new RegExp(`^\\s*${MODS_JVM}(class|interface|struct|enum|record)\\s+([A-Za-z_]\\w*)`), (m) => m[1], 2),
    r(/^\s*(?:(?:public|private|protected|internal|static|virtual|override|abstract|async|sealed|extern|unsafe|new)\s+)+[\w<>[\],.?]+(?:\s+[\w<>[\],.?]+)*?\s+([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:where\s+[^{]+)?(?:\{.*|=>.*)?$/, 'method'),
    INDENTED_METHOD,
  ],
  c: [
    r(/^\s*@(interface|implementation|protocol)\s+(\w+)/, (m) => m[1], 2),
    r(/^\s*(?:typedef\s+)?(struct|union|enum|class|namespace)\s+([A-Za-z_]\w*)\b(?![^{;]*;)/, (m) => m[1], 2),
    r(/^\s*#\s*define\s+([A-Za-z_]\w*)/, 'macro'),
    r(/^(?!\s*(?:return|else|if|while|for|switch|case|typedef|using|do|goto|new|delete)\b)[A-Za-z_][\w\s*&:<>,~]*?[\s*&]([A-Za-z_~][\w:~]*)\s*\([^;{}]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?:\{|$)/, 'function'),
    INDENTED_METHOD,
  ],
  swift: [
    r(/^\s*(?:(?:public|private|fileprivate|internal|open|final|static|class|override|mutating|@\w+)\s+)*(class|struct|enum|protocol|extension|actor)\s+([A-Za-z_]\w*)/, (m) => m[1], 2),
    r(/^\s*(?:(?:public|private|fileprivate|internal|open|final|static|class|override|mutating|@\w+)\s+)*func\s+([A-Za-z_]\w*)/, 'function'),
  ],
  ruby: [
    r(/^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?)/, 'method'),
    r(/^\s*(class|module)\s+([A-Z][\w:]*)/, (m) => m[1], 2),
  ],
  php: [
    r(/^\s*(?:(?:abstract|final)\s+)?(class|interface|trait|enum)\s+([A-Za-z_]\w*)/, (m) => m[1], 2),
    r(/^\s*(?:(?:public|private|protected|static|final|abstract)\s+)*function\s+&?([A-Za-z_]\w*)/, 'function'),
  ],
  lua: [
    r(/^\s*(?:local\s+)?function\s+([A-Za-z_][\w.:]*)/, 'function'),
    r(/^\s*([A-Za-z_][\w.]*)\s*=\s*function\s*\(/, 'function'),
  ],
  shell: [
    r(/^\s*function\s+([A-Za-z_][\w:-]*)/, 'function'),
    r(/^\s*([A-Za-z_][\w:-]*)\s*\(\)\s*\{?/, 'function'),
  ],
  ps: [r(/^\s*function\s+([A-Za-z_][\w-]*)/i, 'function'), r(/^\s*class\s+(\w+)/i, 'class')],
  perl: [r(/^\s*sub\s+([A-Za-z_]\w*)/, 'function'), r(/^\s*package\s+([\w:]+)/, 'package')],
  func: [
    r(/^([a-z_][\w']*)\s*::/, 'function'),
    r(/^(?:data|newtype|type|class)\s+(?:\([^)]*\)\s*=>\s*)?([A-Z][\w']*)/, 'type'),
    r(/^\s*(?:let(?:\s+rec)?|and)\s+(?:inline\s+|private\s+|public\s+|internal\s+)*([a-z_][\w']*)/, 'function'),
    r(/^\s*type\s+(?:'\w+\s+)?([A-Za-z_]\w*)/, 'type'),
    r(/^\s*module\s+([A-Z][\w.]*)/, 'module'),
    r(/^([a-z]\w*)\s*:\s+[A-Za-z(]/, 'function'),
  ],
  lisp: [
    r(/^\s*\(\s*(?:defun|defn-?|defmacro|define|def|defmethod|defgeneric|func|fn)\s+\(?([^\s()]+)/i, 'function'),
    r(/^\s*\(\s*(?:defclass|defstruct|defrecord|deftype|defprotocol|defvar|defparameter|defconstant|module)\s+([^\s()]+)/i, 'definition'),
  ],
  elixir: [
    r(/^\s*defmodule\s+([\w.]+)/, 'module'),
    r(/^\s*defmacrop?\s+([a-z_]\w*[?!]?)/, 'macro'),
    r(/^\s*defp?\s+([a-z_]\w*[?!]?)/, 'function'),
  ],
  erlang: [r(/^-module\((\w+)\)/, 'module'), r(/^([a-z]\w*)\s*\(.*\)\s*(?:when\s+.+)?->/, 'function')],
  sql: [
    r(/^\s*CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TEMP(?:ORARY)?\s+)?(TABLE|VIEW|MATERIALIZED\s+VIEW|FUNCTION|PROCEDURE|INDEX|TRIGGER|TYPE|SEQUENCE|SCHEMA|DATABASE)\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[\]\w.]+)/i, (m) => m[1].toLowerCase(), 2),
    r(/^\s*ALTER\s+TABLE\s+([`"[\]\w.]+)/i, 'alter table'),
  ],
  css: [r(/^([.#@:[]?[\w\-*>\s.#:,[\]="'+~()%]+?)\s*\{/, 'rule')],
  html: [
    r(/<(?:section|header|footer|main|nav|form|table|article|aside|dialog)\b[^>]*\bid=["']([^"']+)/i, 'element'),
    r(/^\s*(?:export\s+)?(?:default\s+)?function\s+([A-Za-z_$][\w$]*)/, 'function'),
  ],
  yaml: [r(/^([A-Za-z_][\w.-]*)\s*:/, 'key')],
  ini: [r(/^\s*\[\[?([^\]]+)\]\]?\s*$/, 'section'), r(/^([A-Za-z_][\w.-]*)\s*=/, 'key')],
  docker: [r(/^\s*(FROM|CMD|ENTRYPOINT|EXPOSE|WORKDIR|ENV|ARG|VOLUME|USER|HEALTHCHECK)\s+(.{1,40})/i, (m) => m[1].toUpperCase(), (m) => m[2].trim())],
  make: [r(/^([A-Za-z0-9_%/$()-][\w.%/$()-]*)\s*:(?![=:])/, 'target'), r(/^\s*(?:function|macro)\s*\(\s*(\w+)/i, 'function')],
  asm: [r(/^\s*([A-Za-z_]\w*)\s+proc\b/i, 'procedure'), r(/^\s*([A-Za-z_.$][\w.$@]*)\s*:/, 'label')],
  r: [r(/^\s*([A-Za-z_.][\w.]*)\s*(?:<-|=)\s*function\s*\(/, 'function')],
  julia: [
    r(/^\s*function\s+([A-Za-z_][\w!.]*)/, 'function'),
    r(/^\s*(?:mutable\s+)?struct\s+(\w+)/, 'struct'),
    r(/^\s*(?:module|abstract\s+type)\s+(\w+)/, 'module'),
  ],
  tex: [r(/^\s*\\(chapter|section|subsection|subsubsection|part)\*?\{([^}]*)\}/, (m) => m[1], 2), r(/^\s*\\(?:new|renew)command\*?\{?\\(\w+)/, 'command')],
  hdl: [
    r(/^\s*(module|interface|package|program|class)\s+(\w+)/, (m) => m[1], 2),
    r(/^\s*(entity|architecture|package)\s+(\w+)/i, (m) => m[1].toLowerCase(), 2),
  ],
  generic: [
    r(/\b(?:function|func|fn|def|sub|proc|fun|procedure|method)\s+([A-Za-z_][\w.:$]*)/, 'function'),
    r(/^\s*(?:(?:pub|public|export|private)\s+)*(class|struct|interface|enum|trait|module|namespace|object|record|protocol|type)\s+([A-Za-z_][\w.:$]*)/, (m) => m[1], 2),
  ],
};

const COMMENT_TOKENS: Record<Family, string[]> = {
  js: ['//', '/*', '*'], jvm: ['//', '/*', '*'], csharp: ['//', '/*', '*'], c: ['//', '/*', '*'], go: ['//', '/*', '*'],
  rust: ['//', '/*', '*'], swift: ['//', '/*', '*'], php: ['//', '/*', '*', '#'], css: ['//', '/*', '*'], hdl: ['//', '/*', '*', '--'],
  py: ['#'], ruby: ['#'], shell: ['#', 'rem ', '::'], ps: ['#', '<#'], perl: ['#'], yaml: ['#'], ini: ['#', ';'], docker: ['#'],
  make: ['#'], elixir: ['#'], r: ['#'], julia: ['#'], lua: ['--'], sql: ['--', '/*', '*'], func: ['--', '(*', '*', '//'],
  lisp: [';'], erlang: ['%'], tex: ['%'], asm: [';', '#', '//', '/*', '*', '@'], html: ['<!--'], generic: ['//', '#', '--', ';', '%', '/*', '*'],
};

const IMPORT_RULES: Partial<Record<Family, RegExp[]>> = {
  js: [
    /\bimport\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g,
    /\brequire\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bexport\s+[^'"]*?\s+from\s+['"]([^'"]+)['"]/g,
  ],
  py: [/^\s*from\s+([\w.]+)\s+import\b/gm, /^\s*import\s+([\w.]+(?:\s+as\s+\w+)?(?:\s*,\s*[\w.]+(?:\s+as\s+\w+)?)*)/gm],
  go: [/^\s*(?:import\s+)?(?:[\w.]+\s+)?"([\w./-]+\.[\w./-]+|[a-z][\w/-]*)"\s*$/gm],
  rust: [/^\s*(?:pub\s+)?use\s+([\w]+)/gm, /^\s*extern\s+crate\s+(\w+)/gm],
  jvm: [/^\s*import\s+(?:static\s+)?([\w.]+)/gm],
  csharp: [/^\s*using\s+(?:static\s+)?([\w.]+)\s*;/gm],
  c: [/^\s*#\s*(?:include|import)\s*[<"]([^>"]+)[>"]/gm],
  ruby: [/^\s*require(?:_relative)?\s*\(?\s*['"]([^'"]+)['"]/gm],
  php: [/^\s*use\s+([\w\\]+)/gm, /^\s*(?:require|include)(?:_once)?\s*\(?\s*['"]([^'"]+)['"]/gm],
  swift: [/^\s*(?:@\w+\s+)?import\s+(?:\w+\s+)?([\w.]+)/gm],
  lua: [/\brequire\s*\(?\s*['"]([^'"]+)['"]/g],
  perl: [/^\s*(?:use|require)\s+([A-Z][\w:]+)/gm],
  shell: [/^\s*(?:source|\.)\s+([^\s;]+)/gm],
  func: [/^\s*import\s+(?:qualified\s+)?([\w.]+)/gm, /^\s*open\s+([A-Z][\w.]*)/gm],
  elixir: [/^\s*(?:alias|import|use|require)\s+([\w.]+)/gm],
  r: [/\b(?:library|require)\(\s*["']?([\w.]+)/g],
  julia: [/^\s*(?:using|import)\s+([\w.]+)/gm],
  css: [/@import\s+(?:url\()?['"]?([^'")\s;]+)/g],
  html: [/<script[^>]+src=["']([^"']+)/gi, /<link[^>]+href=["']([^"']+)/gi, /\bimport\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g],
  docker: [/^\s*FROM\s+(?:--\S+\s+)?(\S+)/gim],
  make: [/^\s*-?include\s+(\S+)/gm],
  generic: [/^\s*(?:import|using|use|require|include|load)\s*\(?\s*['"<]?([\w./\\:-]+)/gm],
};

interface SignalDef {
  id: string;
  re: RegExp;
}

const SIGNALS: SignalDef[] = [
  { id: 'async', re: /\basync\b|\bawait\b|\bPromise\b|\basyncio\b|\btokio\b|\bCompletableFuture\b|\bcoroutine\b|\bgo\s+func\b/ },
  { id: 'network', re: /\bfetch\(|\bhttps?:\/\/|\baxios\b|\brequests\.(?:get|post)|\bHttpClient\b|\bWebSocket\b|\bnet\/http\b|\bXMLHttpRequest\b|\burllib\b|\breqwest\b|\bsocket\b/ },
  { id: 'files', re: /\bfs\.|\breadFile|\bwriteFile|\bfopen\b|\bFile\.|\bos\.path\b|\bstd::fs\b|\bioutil\b|\bfstream\b|\bBufferedReader\b|\bFileInputStream\b|\bopen\(\s*['"]/ },
  { id: 'process', re: /\bchild_process\b|\bsubprocess\b|\bos\.system\b|\bProcessBuilder\b|\bstd::process\b|\bos\/exec\b|\bspawn\(/ },
  { id: 'database', re: /\bSELECT\s+[\s\S]{1,80}?\bFROM\b|\bINSERT\s+INTO\b|\bsqlite\b|\bmongoose\b|\bpostgres|\bmysql\b|\bSQLAlchemy\b|\bprisma\b|\bjdbc\b/i },
  { id: 'env', re: /\bprocess\.env\b|\bos\.environ\b|\bgetenv\b|\bSystem\.getenv\b|\benv::var\b/ },
  { id: 'cli', re: /\bprocess\.argv\b|\bsys\.argv\b|\bargparse\b|\bargc\b|\bflag\.\w+\(|\bclap\b|\bcommander\b|\byargs\b/ },
  { id: 'threads', re: /\bThread\b|\bthreading\b|\bMutex\b|\bstd::thread\b|\bsync\.(?:Mutex|WaitGroup)\b|\bWorker\b/ },
  { id: 'ui', re: /\buseState\b|\bReact\b|\bQWidget\b|\bGtk\w*\b|\bWinForms\b|\bSwiftUI\b|\bUIView\b|\bJPanel\b|\bTkinter\b|\btkinter\b/ },
  { id: 'web', re: /\bexpress\(|\bapp\.(?:get|post|use)\(|@RestController|@app\.route|\bFlask\b|\bFastAPI\b|\bhttp\.HandleFunc\b|\bRouter\b/ },
  { id: 'crypto', re: /\bcrypto\b|\bsha\d+\b|\bmd5\b|\bAES\b|\bbcrypt\b|\bhmac\b/i },
  { id: 'memory', re: /\bmalloc\s*\(|\bcalloc\s*\(|\bfree\s*\(|\bunsafe\b/ },
  { id: 'gpu', re: /\bCUDA\b|\b__global__\b|\bglDraw|\bvkCmd|\bID3D\w+|\bwgpu\b/i },
  { id: 'vscode', re: /\bvscode\.\w+/ },
  { id: 'logging', re: /\bconsole\.(?:log|error|warn)\b|\blogger\b|\blogging\.\w+|\blog::/ },
];

const ENTRY_POINT_RULES: Array<[RegExp, string]> = [
  [/\bint\s+main\s*\(/, 'main()'],
  [/\bfn\s+main\s*\(/, 'main()'],
  [/\bfunc\s+main\s*\(/, 'main()'],
  [/\bpublic\s+static\s+void\s+main\s*\(/, 'main()'],
  [/\bstatic\s+(?:async\s+)?(?:void|int|Task)\s+Main\s*\(/, 'Main()'],
  [/\bif\s+__name__\s*==\s*['"]__main__['"]/, '__main__ guard'],
  [/^#!\//, 'shebang line'],
];

const TEST_ROLE = 'a set of automated tests';

const ROLE_RULES: Array<[RegExp, string]> = [
  [/(^|[/._-])(tests?|specs?|__tests__|e2e)([/._-]|$)/, TEST_ROLE],
  [/(^|\/)(index|mod|__init__|lib|mod)\.[\w.]+$/, 'the entry point that ties a package or module together'],
  [/(^|\/)(main|app|program|server|cli|__main__)\.[\w.]+$/, 'the application entry point'],
  [/(^|[/._-])(config|configuration|settings)([/._-]|$)|\/\.[a-z]+rc(\.|$)/, 'project configuration'],
  [/(^|[/._-])(types?|models?|schemas?|entities|entity|dto)([/._-]|$)/, 'type and data model definitions'],
  [/(^|[/._-])(utils?|helpers?|common|shared)([/._-]|$)/, 'shared helper utilities'],
  [/(^|[/._-])(constants?|enums?)([/._-]|$)/, 'a collection of constants'],
  [/(^|[/._-])(routes?|router|controllers?|handlers?|endpoints?|api)([/._-]|$)/, 'request routing and handling'],
  [/(^|[/._-])(services?|providers?|managers?|repositories|repository)([/._-]|$)/, 'service layer logic'],
  [/(^|[/._-])(components?|views?|pages?|screens?|widgets?)([/._-]|$)/, 'user interface code'],
  [/(^|[/._-])(middleware|hooks?|plugins?)([/._-]|$)/, 'extension and middleware logic'],
  [/(^|[/._-])(migrations?|seeds?)([/._-]|$)/, 'a database migration'],
  [/(^|[/._-])(build|gulpfile|webpack|rollup|vite|makefile|cmakelists)([/._-]|$)/, 'build tooling'],
];

const TEST_LINE = /^\s*(?:it|test|describe|suite)\s*\(|^\s*def\s+test_|^\s*@Test\b|^\s*func\s+Test\w+\(|^\s*#\[test\]|^\s*(?:public\s+)?void\s+test\w+\(|^\s*TEST(?:_F)?\(/;
const NOISE_DOC = /eslint|prettier|ts-|tslint|noqa|pragma|shellcheck|vim?:|-\*-|coding[:=]|spdx|copyright|licen[sc]e|all rights|@generated|jshint|istanbul|c8 ignore/i;

function commentTokens(spec: LanguageSpec): string[] {
  const tokens = [...COMMENT_TOKENS[spec.family]];
  const style = spec.style;
  if (style.kind === 'line') {
    tokens.push(lineToken(style).toLowerCase());
  } else {
    tokens.push(style.open.toLowerCase());
  }
  return unique(tokens.filter(Boolean));
}

function startsWithComment(trimmedLower: string, tokens: string[]): boolean {
  return tokens.some((token) => trimmedLower.startsWith(token));
}

function stripCommentDecor(line: string): string {
  return line
    .replace(/^\s*(?:\/\/[/!]?|\/\*+!?|\*+\/?|#+!?|--+|;+|%+|<!--|\(\*|\{-|"""|'''|=begin|=pod|!)\s*/i, '')
    .replace(/\s*(?:\*\/|-->|\*\)|-\}|"""|''')\s*$/, '')
    .trim();
}

function extractLeadingDoc(lines: string[], spec: LanguageSpec, tokens: string[]): string | null {
  let i = 0;
  while (
    i < lines.length &&
    i < 8 &&
    (lines[i].trim() === '' ||
      /^#!|^<\?xml|^<\?php|^<!doctype|^#.*coding[:=]/i.test(lines[i].trim()) ||
      spec.prolog.some((rule) => rule.re.test(lines[i].trim())))
  ) {
    i++;
  }
  if (i >= lines.length) {
    return null;
  }
  const collected: string[] = [];
  const first = lines[i].trim();

  if (spec.family === 'py' && /^[rRuUbB]?("""|''')/.test(first)) {
    const chunk = lines.slice(i, i + 40).join('\n');
    const doc = /^[rRuUbB]?("""|''')([\s\S]*?)\1/.exec(chunk.trimStart());
    if (!doc) {
      return null;
    }
    collected.push(...doc[2].split('\n').map((line) => line.trim()));
  } else if (/^(?:\/\*|<!--|\(\*|\{-)/.test(first)) {
    for (let j = i; j < Math.min(lines.length, i + 60); j++) {
      const t = lines[j].trim();
      collected.push(stripCommentDecor(t));
      if (/\*\/|-->|\*\)|-\}/.test(t)) {
        break;
      }
    }
  } else if (startsWithComment(first.toLowerCase(), tokens)) {
    for (let j = i; j < Math.min(lines.length, i + 60); j++) {
      const t = lines[j].trim();
      if (!startsWithComment(t.toLowerCase(), tokens)) {
        break;
      }
      collected.push(stripCommentDecor(t));
    }
  } else {
    return null;
  }

  const kept = collected.filter((line) => line && !NOISE_DOC.test(line) && !/^@\w+/.test(line) && /[A-Za-z]/.test(line));
  const text = cleanText(kept.join(' '));
  if (text.length < 12) {
    return null;
  }
  return text.length > 320 ? `${text.slice(0, 317).trimEnd()}...` : text;
}


const DECORATOR_LINE = /^\s*(?:@[\w.]+(?:\(.*\))?|\[[\w\s,.()="':]+\]|#\[.*\]|export\s*|public\s*)\s*$/;
const DIRECTIVE_COMMENT = /^(?:\/\/|#|--|;)\s*(?:eslint|prettier|@ts-|noqa|pragma|region|endregion|nolint|istanbul|c8|jshint|vim?:|-\*-)/i;

/** The comment block directly above a declaration (JSDoc, ///, # lines, block comments). */
function commentAbove(lines: string[], index: number, tokens: string[]): string | null {
  let i = index - 1;
  while (i >= 0 && DECORATOR_LINE.test(lines[i])) {
    i--;
  }
  if (i < 0) {
    return null;
  }
  const parts: string[] = [];
  const t = lines[i].trim();
  if (/\*\/\s*$/.test(t)) {
    let j = i;
    while (j >= 0 && i - j < 80 && !/\/\*/.test(lines[j])) {
      j--;
    }
    if (j < 0 || !/\/\*/.test(lines[j])) {
      return null;
    }
    for (let k = j; k <= i; k++) {
      parts.push(stripCommentDecor(lines[k]));
    }
  } else if (startsWithComment(t.toLowerCase(), tokens) && !DIRECTIVE_COMMENT.test(t)) {
    while (i >= 0 && parts.length < 16) {
      const line = lines[i].trim();
      if (!startsWithComment(line.toLowerCase(), tokens) || DIRECTIVE_COMMENT.test(line)) {
        break;
      }
      parts.unshift(stripCommentDecor(line));
      i--;
    }
  } else {
    return null;
  }
  return cleanDoc(parts);
}

function cleanDoc(parts: string[]): string | null {
  const kept = parts.filter((line) => line && !/^(?:TODO|FIXME|HACK|XXX)\b/i.test(line) && !/^@(?:param|returns?|return|throws?|type|template|see|since|example|deprecated)\b/i.test(line) && !NOISE_DOC.test(line) && /[A-Za-z]/.test(line));
  const text = cleanText(kept.join(' '));
  if (text.length < 8) {
    return null;
  }
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s|$)/g);
  const picked = sentences ? sentences.slice(0, 2).join(' ').trim() : text;
  return picked.length > 240 ? `${picked.slice(0, 237).trimEnd()}...` : picked;
}

/** Python-style docstring directly under the declaration. */
function docstringBelow(lines: string[], index: number): string | null {
  for (let i = index + 1; i < Math.min(lines.length, index + 4); i++) {
    const t = lines[i].trim();
    if (!t) {
      continue;
    }
    const m = /^[rRuUbB]?("""|\'\'\')(.*)$/.exec(t);
    if (!m) {
      return null;
    }
    const collected = [m[2]];
    if (!m[2].includes(m[1])) {
      for (let j = i + 1; j < Math.min(lines.length, i + 20); j++) {
        collected.push(lines[j]);
        if (lines[j].includes(m[1])) {
          break;
        }
      }
    }
    return cleanDoc(collected.join(' ').split(m[1])[0].split('\n').map((l) => l.trim()));
  }
  return null;
}

function signatureOf(line: string, name: string): string | undefined {
  const text = line.trim().replace(/\s*(?:\{|=>|\bdo\b\s*$|:\s*$|=\s*$).*$/, '');
  const at = text.indexOf(name);
  if (at < 0) {
    return undefined;
  }
  const from = text.slice(at);
  const after = from.slice(name.length).trimStart();
  if (!after.startsWith('(') && !after.startsWith('<') && !after.startsWith('[')) {
    return undefined;
  }
  return from.length > 110 ? `${from.slice(0, 107).trimEnd()}...` : from;
}

const FUNCTION_LIKE = new Set(['function', 'method', 'procedure', 'trigger']);

function detectRole(fsPath: string): string | null {
  const normalized = fsPath.replace(/\\/g, '/').toLowerCase();
  for (const [re, role] of ROLE_RULES) {
    if (re.test(normalized)) {
      return role;
    }
  }
  return null;
}

function extractImports(text: string, family: Family): string[] {
  const rules = IMPORT_RULES[family] ?? IMPORT_RULES.generic ?? [];
  const found: string[] = [];
  for (const rule of rules) {
    rule.lastIndex = 0;
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = rule.exec(text)) !== null && guard++ < 500) {
      const raw = (m[1] ?? '').trim();
      const values = family === 'py' ? raw.split(',').map((part) => part.trim().split(/\s+/)[0]) : [raw];
      for (const value of values) {
        if (value && value.length < 80) {
          found.push(value);
        }
      }
      if (m[0].length === 0) {
        rule.lastIndex++;
      }
    }
  }
  return unique(found).slice(0, 24);
}

export function analyze(body: string, spec: LanguageSpec, fsPath: string): Facts {
  const family = spec.family;
  const info = indexLines(body);
  const lines = info.map((l) => body.slice(l.start, l.end));
  const tokens = commentTokens(spec);
  const rules = DECLARATION_RULES[family];

  let codeLines = 0;
  let commentLines = 0;
  let blankLines = 0;
  let testCount = 0;
  let todoCount = 0;
  const declarations: Declaration[] = [];
  const codeBuffer: string[] = [];
  let inBlockComment = false;

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '') {
      blankLines++;
      return;
    }
    if (/\b(?:TODO|FIXME|HACK|XXX)\b/.test(line)) {
      todoCount++;
    }
    const lower = trimmed.toLowerCase();
    if (inBlockComment) {
      commentLines++;
      if (/\*\/|-->|\*\)|-\}/.test(trimmed)) {
        inBlockComment = false;
      }
      return;
    }
    if (startsWithComment(lower, tokens)) {
      commentLines++;
      if (/^(?:\/\*|<!--|\(\*|\{-)/.test(trimmed) && !/\*\/|-->|\*\)|-\}/.test(trimmed)) {
        inBlockComment = true;
      }
      return;
    }
    codeLines++;
    codeBuffer.push(line);
    if (TEST_LINE.test(line)) {
      testCount++;
    }
    if (declarations.length < 800) {
      for (const rule of rules) {
        const m = rule.re.exec(line);
        if (m && (!rule.confirm || rule.confirm(lines, index))) {
          const kind = typeof rule.kind === 'function' ? rule.kind(m) : rule.kind;
          const name = rule.name(m).trim();
          if (name && name.length < 80 && !/^(?:if|for|while|switch|return|else|catch)$/.test(name)) {
            const indent = line.length - line.trimStart().length;
            declarations.push({ kind, name, line: index + 1, indent });
          }
          break;
        }
      }
    }
  });

  // Per-declaration documentation, signatures and sizes.
  for (let n = 0; n < declarations.length && n < 600; n++) {
    const decl = declarations[n];
    const index = decl.line - 1;
    decl.doc = (family === 'py' ? docstringBelow(lines, index) : null) ?? commentAbove(lines, index, tokens) ?? undefined;
    if (FUNCTION_LIKE.has(decl.kind)) {
      decl.signature = signatureOf(lines[index], decl.name);
    }
  }
  const longestFunctions: Facts['longestFunctions'] = [];
  declarations.forEach((decl, n) => {
    if (!FUNCTION_LIKE.has(decl.kind)) {
      return;
    }
    const next = declarations.slice(n + 1).find((d) => d.indent <= decl.indent);
    const span = (next ? next.line : lines.length + 1) - decl.line;
    if (span >= 30) {
      longestFunctions.push({ name: decl.name, lines: span, line: decl.line });
    }
  });
  longestFunctions.sort((a, b) => b.lines - a.lines);

  const todos: TodoItem[] = [];
  lines.forEach((line, n) => {
    if (todos.length >= 60 || !/\b(?:TODO|FIXME|HACK|XXX)\b/.test(line)) {
      return;
    }
    const m = /\b(TODO|FIXME|HACK|XXX)\b[:\s(!-]*(.*)$/.exec(line);
    if (m) {
      todos.push({ line: n + 1, tag: m[1], text: cleanText(m[2].replace(/\*\/\s*$|-->\s*$/, '')).slice(0, 110) });
    }
  });
  const errorHandling = {
    tries: (codeBuffer.join('\n').match(/\b(?:try|rescue|catch|except)\b/g) ?? []).length,
    throws: (codeBuffer.join('\n').match(/\b(?:throw|raise|panic!?)\b/g) ?? []).length,
  };

  const role = detectRole(fsPath);
  const imports = extractImports(body, family);
  const stubInfo =
    family === 'yaml' || family === 'ini'
      ? { findings: detectDataPlaceholders(lines, family), functionCount: 0 }
      : detectStubs(lines, declarations, {
          family,
          isComment: (lower) => startsWithComment(lower, tokens),
          isTest: role === TEST_ROLE,
        });
  const signals = SIGNALS.filter((signal) => signal.re.test(body)).map((signal) => signal.id);
  let entryPoint: string | null = null;
  for (const [re, label] of ENTRY_POINT_RULES) {
    if (re.test(body)) {
      entryPoint = label;
      break;
    }
  }

  return {
    fileName: baseName(fsPath),
    languageName: spec.name,
    family,
    totalLines: lines.length,
    codeLines,
    commentLines,
    blankLines,
    role,
    leadingDoc: extractLeadingDoc(lines, spec, tokens),
    imports,
    declarations,
    signals,
    entryPoint,
    testCount,
    todoCount,
    stubs: stubInfo.findings,
    functionCount: stubInfo.functionCount,
    requirements: extractRequirements(codeBuffer.join('\n'), family, imports),
    todos,
    errorHandling,
    longestFunctions: longestFunctions.slice(0, 5),
  };
}
