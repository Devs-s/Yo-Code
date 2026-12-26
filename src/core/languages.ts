/**
 * The language table: which comment syntax each language uses, and how to
 * recognise a file as belonging to a language (VS Code language id, file name,
 * extension, shebang or content sniffing).
 */
import * as path from 'node:path';
import { baseName, extName } from './text';
import { CommentStyle, parseCustomComment, STYLES, StyleKey } from './commentStyles';

/** Coarse language families; the analyzer picks its regular expressions from these. */
export type Family =
  | 'js' | 'py' | 'go' | 'rust' | 'jvm' | 'csharp' | 'c' | 'swift' | 'ruby' | 'php' | 'lua'
  | 'shell' | 'ps' | 'perl' | 'func' | 'lisp' | 'elixir' | 'erlang' | 'sql' | 'css' | 'html'
  | 'yaml' | 'ini' | 'docker' | 'make' | 'asm' | 'r' | 'julia' | 'tex' | 'hdl' | 'generic';

/** A line at the very top of a file that must stay first (shebang, XML prolog, ...). */
export interface PrologRule {
  readonly re: RegExp;
  /** Highest zero-based line index where the rule may match. */
  readonly maxLine: number;
}

export interface LanguageSpec {
  readonly key: string;
  readonly name: string;
  readonly style: CommentStyle;
  readonly family: Family;
  readonly prolog: readonly PrologRule[];
  /** The first line must match, otherwise the file is skipped (PHP needs "<?php"). */
  readonly requireFirst?: RegExp;
  /** Skip the file when its first line matches (Astro front matter). */
  readonly skipIfFirstLine?: RegExp;
  /** Insert after a leading "---" front matter block (Markdown). */
  readonly frontMatter?: boolean;
}

interface Extra {
  files?: string[];
  prolog?: PrologRule[];
  requireFirst?: RegExp;
  skipIfFirstLine?: RegExp;
  frontMatter?: boolean;
}

interface Def extends Extra {
  name: string;
  style: StyleKey;
  family: Family;
  ids: string[];
  exts: string[];
}

const defs: Def[] = [];
const d = (name: string, style: StyleKey, family: Family, ids: string[], exts: string[], extra: Extra = {}): void => {
  defs.push({ name, style, family, ids, exts, ...extra });
};

const CHARSET: PrologRule = { re: /^@charset\b/i, maxLine: 0 };

// ---- JavaScript / TypeScript / web ---------------------------------------------------------
d('JavaScript', 'c', 'js', ['javascript', 'javascriptreact'], ['.js', '.jsx', '.mjs', '.cjs', '.es6', '.es']);
d('TypeScript', 'c', 'js', ['typescript', 'typescriptreact'], ['.ts', '.tsx', '.mts', '.cts']);
d('JSON with Comments', 'c', 'generic', ['jsonc', 'json5'], ['.jsonc', '.json5']);
d('CoffeeScript', 'hash', 'js', ['coffeescript'], ['.coffee', '.cson']);
d('LiveScript', 'hash', 'js', ['livescript'], ['.ls']);
d('Elm', 'dashes', 'func', ['elm'], ['.elm']);
d('ReScript', 'slash', 'js', ['rescript'], ['.res', '.resi']);
d('ReasonML', 'c', 'func', ['reason'], ['.re', '.rei']);
d('PureScript', 'dashes', 'func', ['purescript'], ['.purs']);
d('Svelte', 'html', 'html', ['svelte'], ['.svelte']);
d('Vue', 'html', 'html', ['vue'], ['.vue']);
d('Astro', 'html', 'html', ['astro'], ['.astro'], { skipIfFirstLine: /^---\s*$/ });
d('Dart', 'c', 'jvm', ['dart'], ['.dart']);
d('WebAssembly Text', 'semi2', 'lisp', ['wat', 'wasm'], ['.wat', '.wast']);

// ---- C family and systems languages --------------------------------------------------------
d('C', 'c', 'c', ['c'], ['.c', '.h']);
d('C++', 'c', 'c', ['cpp'], ['.cpp', '.cc', '.cxx', '.c++', '.cp', '.hpp', '.hh', '.hxx', '.h++', '.ipp', '.tpp', '.inl', '.ixx', '.cppm']);
d('Objective-C', 'c', 'c', ['objective-c', 'objective-cpp'], ['.mm']);
d('CUDA', 'c', 'c', ['cuda-cpp', 'cuda'], ['.cu', '.cuh']);
d('OpenCL', 'c', 'c', ['opencl'], []);
d('C#', 'slash', 'csharp', ['csharp'], ['.cs', '.csx']);
d('Java', 'c', 'jvm', ['java'], ['.java']);
d('Kotlin', 'c', 'jvm', ['kotlin'], ['.kt', '.kts']);
d('Scala', 'c', 'jvm', ['scala'], ['.scala', '.sc', '.sbt']);
d('Groovy', 'c', 'jvm', ['groovy'], ['.groovy', '.gvy', '.gradle'], { files: ['jenkinsfile'] });
d('Go', 'c', 'go', ['go'], ['.go']);
d('Rust', 'slash', 'rust', ['rust'], ['.rs']);
d('Swift', 'slash', 'swift', ['swift'], ['.swift'], { prolog: [{ re: /^\/\/\s*swift-tools-version/i, maxLine: 0 }] });
d('Zig', 'slash', 'generic', ['zig'], ['.zig']);
d('D', 'c', 'c', ['d'], ['.d', '.di']);
d('Nim', 'hash', 'generic', ['nim'], ['.nim', '.nims', '.nimble']);
d('Crystal', 'hash', 'ruby', ['crystal'], ['.cr']);
d('V', 'slash', 'go', ['v'], ['.vv']);
d('Odin', 'slash', 'generic', ['odin'], ['.odin']);
d('Hare', 'slash', 'generic', ['hare'], ['.ha']);
d('Gleam', 'slash', 'generic', ['gleam'], ['.gleam']);
d('Pony', 'c', 'generic', ['pony'], ['.pony']);
d('Ballerina', 'slash', 'generic', ['ballerina'], ['.bal']);
d('Move', 'c', 'generic', ['move'], ['.move']);
d('Cairo', 'slash', 'generic', ['cairo'], ['.cairo']);
d('Carbon', 'slash', 'generic', ['carbon'], ['.carbon']);
d('Solidity', 'c', 'jvm', ['solidity'], ['.sol']);
d('Vyper', 'hash', 'py', ['vyper'], ['.vy']);
d('Mojo', 'hash', 'generic', ['mojo'], ['.mojo']);
d('Haxe', 'c', 'jvm', ['haxe'], ['.hx']);
d('ActionScript', 'c', 'jvm', ['actionscript'], ['.as']);
d('GameMaker Language', 'slash', 'generic', ['gml'], ['.gml']);
d('Jai', 'slash', 'generic', ['jai'], ['.jai']);
d('Squirrel', 'slash', 'generic', ['squirrel'], ['.nut']);
d('GDScript', 'hash', 'generic', ['gdscript'], ['.gd']);
d('Apex', 'c', 'jvm', ['apex'], ['.apex', '.trigger']);
d('Chapel', 'c', 'generic', ['chapel'], ['.chpl']);
d('AIDL', 'c', 'jvm', ['aidl'], ['.aidl']);
d('OpenSCAD', 'slash', 'generic', ['openscad'], ['.scad']);

// ---- Scripting languages -------------------------------------------------------------------
d('Python', 'hash', 'py', ['python'], ['.py', '.pyw', '.pyi', '.pyx', '.pxd', '.pxi', '.gyp', '.gypi', '.wsgi'], {
  files: ['sconstruct', 'sconscript', 'wscript'],
});
d('Ruby', 'hash', 'ruby', ['ruby'], ['.rb', '.rake', '.gemspec', '.ru', '.podspec', '.jbuilder', '.rbs', '.thor', '.rbi'], {
  files: ['rakefile', 'gemfile', 'guardfile', 'vagrantfile', 'capfile', 'podfile', 'fastfile', 'brewfile', 'appfile', 'berksfile', 'dangerfile'],
});
d('Perl', 'hash', 'perl', ['perl'], ['.pm', '.perl', '.psgi', '.pod']);
d('Raku', 'hash', 'perl', ['raku', 'perl6'], ['.raku', '.rakumod', '.p6', '.pm6']);
d('PHP', 'c', 'php', ['php'], ['.php', '.php3', '.php4', '.php5', '.php7', '.php8', '.phps', '.phpt'], {
  requireFirst: /^<\?php/i,
  prolog: [{ re: /^<\?php/i, maxLine: 0 }],
});
d('Lua', 'dashes', 'lua', ['lua'], ['.lua', '.luau', '.rockspec']);
d('Tcl', 'hash', 'generic', ['tcl'], ['.tcl', '.tk', '.itcl', '.sdc', '.xdc']);
d('Expect', 'hash', 'generic', ['expect'], ['.exp']);
d('AWK', 'hash', 'generic', ['awk'], ['.awk']);
d('sed', 'hash', 'generic', ['sed'], ['.sed']);
d('jq', 'hash', 'generic', ['jq'], ['.jq']);
d('Shell', 'hash', 'shell', ['shellscript', 'shell', 'bash', 'sh', 'zsh', 'ksh'], ['.sh', '.bash', '.zsh', '.ksh', '.csh', '.tcsh', '.ash', '.dash', '.command', '.bats', '.zsh-theme'], {
  files: ['.bashrc', '.zshrc', '.profile', '.bash_profile', '.bash_aliases', '.bash_logout', '.zprofile', '.zshenv', '.kshrc', '.cshrc', 'pkgbuild'],
});
d('Fish', 'hash', 'shell', ['fish'], ['.fish']);
d('PowerShell', 'hash', 'ps', ['powershell'], ['.ps1', '.psm1', '.psd1', '.ps1xml']);
// REM lines are echoed while ECHO is on, so the header must come after "@echo off".
d('Batch', 'rem', 'shell', ['bat', 'batch'], ['.bat', '.cmd', '.btm'], { prolog: [{ re: /^\s*@?echo\s+off\s*$/i, maxLine: 1 }] });
d('Nushell', 'hash', 'shell', ['nushell'], ['.nu']);
d('VBScript', 'apos', 'generic', ['vbscript'], ['.vbs', '.wsf']);
d('Visual Basic', 'apos', 'generic', ['vb'], ['.vb']);
d('AppleScript', 'dashes', 'generic', ['applescript'], ['.applescript']);
d('AutoHotkey', 'semi', 'generic', ['ahk', 'autohotkey'], ['.ahk', '.ahk2']);
d('AutoIt', 'semi', 'generic', ['autoit'], ['.au3']);
d('Vim Script', 'dquote', 'generic', ['viml', 'vim'], ['.vim', '.vimrc'], { files: ['.vimrc', '_vimrc', 'vimrc'] });
d('Gnuplot', 'hash', 'generic', ['gnuplot'], ['.gp', '.plt', '.gnuplot']);
d('Forth', 'bslash', 'generic', ['forth'], ['.fth', '.4th', '.forth']);
d('Smali', 'hash', 'generic', ['smali'], ['.smali']);

// ---- Scientific / numeric -------------------------------------------------------------------
d('R', 'hash', 'r', ['r'], ['.r', '.rscript']);
d('Julia', 'hash', 'julia', ['julia'], ['.jl']);
d('MATLAB', 'percent', 'generic', ['matlab', 'octave'], ['.matlab']);
d('Wolfram Language', 'paren', 'func', ['wolfram'], ['.wl', '.wls']);
d('SAS', 'c', 'generic', ['sas'], ['.sas']);
d('Fortran', 'bang', 'generic', ['fortran', 'fortran-modern', 'fortran_free-form', 'fortran_fixed-form'], ['.f', '.for', '.f77', '.f90', '.f95', '.f03', '.f08', '.fpp']);
d('Ada', 'dashes', 'generic', ['ada'], ['.adb', '.ads', '.ada']);
d('Pascal', 'paren', 'generic', ['pascal', 'objectpascal'], ['.pas', '.dpr', '.lpr']);

// ---- Functional / logic ---------------------------------------------------------------------
d('Haskell', 'dashes', 'func', ['haskell'], ['.hs', '.hsc']);
d('Cabal', 'dashes', 'generic', ['cabal'], ['.cabal']);
d('Idris', 'dashes', 'func', ['idris'], ['.idr']);
d('Agda', 'dashes', 'func', ['agda'], ['.agda']);
d('Lean', 'dashes', 'func', ['lean'], ['.lean']);
d('Dhall', 'dashes', 'generic', ['dhall'], ['.dhall']);
d('OCaml', 'paren', 'func', ['ocaml'], ['.ml', '.mli', '.mll', '.mly']);
d('F#', 'slash', 'func', ['fsharp'], ['.fs', '.fsi', '.fsx']);
d('Coq', 'paren', 'generic', ['coq'], ['.coq']);
d('Isabelle', 'paren', 'generic', ['isabelle'], ['.thy']);
d('Standard ML', 'paren', 'func', ['sml'], ['.sml', '.sig']);
d('Erlang', 'percent2', 'erlang', ['erlang'], ['.erl', '.hrl', '.escript']);
d('Elixir', 'hash', 'elixir', ['elixir'], ['.ex', '.exs']);
d('Prolog', 'percent', 'generic', ['prolog'], ['.prolog']);
d('Clojure', 'semi2', 'lisp', ['clojure'], ['.clj', '.cljs', '.cljc']);
d('Common Lisp', 'semi2', 'lisp', ['lisp', 'commonlisp'], ['.lisp', '.lsp', '.asd']);
d('Emacs Lisp', 'semi2', 'lisp', ['emacs-lisp'], ['.el']);
d('Scheme', 'semi2', 'lisp', ['scheme'], ['.scm', '.ss', '.sld']);
d('Racket', 'semi2', 'lisp', ['racket'], ['.rkt'], { prolog: [{ re: /^#lang\b/, maxLine: 0 }] });
d('Fennel', 'semi2', 'lisp', ['fennel'], ['.fnl']);
d('Janet', 'hash', 'lisp', ['janet'], ['.janet']);
d('Hy', 'semi', 'lisp', ['hy'], ['.hy']);

// ---- Assembly, IR and hardware --------------------------------------------------------------
d('Assembly (NASM/MASM/FASM)', 'semi', 'asm', ['asm', 'nasm', 'masm', 'x86asm', 'fasm'], ['.asm', '.nasm', '.masm', '.fasm']);
d('Assembly (GNU)', 'c', 'asm', ['gas', 'arm', 'arm64', 'riscv', 'gnuassembler'], ['.s', '.sx']);
d('LLVM IR', 'semi', 'asm', ['llvm'], ['.ll']);
d('MLIR', 'slash', 'generic', ['mlir'], ['.mlir']);
d('TableGen', 'slash', 'generic', ['tablegen'], ['.td']);
d('Verilog', 'c', 'hdl', ['verilog'], ['.vh']);
d('SystemVerilog', 'c', 'hdl', ['systemverilog'], ['.sv', '.svh']);
d('VHDL', 'dashes', 'hdl', ['vhdl'], ['.vhd', '.vhdl']);
d('Bluespec', 'slash', 'hdl', ['bluespec'], ['.bsv']);
d('Device Tree', 'slash', 'generic', ['dts', 'devicetree'], ['.dts', '.dtsi']);
d('Linker Script', 'c', 'generic', ['linkerscript'], ['.ld', '.lds']);

// ---- Shaders --------------------------------------------------------------------------------
d('GLSL', 'c', 'c', ['glsl'], ['.glsl', '.vert', '.frag', '.geom', '.tesc', '.tese', '.comp']);
d('HLSL', 'c', 'c', ['hlsl'], ['.hlsl', '.fx', '.fxh', '.hlsli', '.cginc', '.cg', '.compute', '.usf', '.ush']);
d('WGSL', 'c', 'c', ['wgsl'], ['.wgsl']);
d('Metal', 'c', 'c', ['metal'], ['.metal']);
d('ShaderLab', 'c', 'c', ['shaderlab'], ['.shader']);

// ---- Markup, templates and styles -----------------------------------------------------------
d('HTML', 'html', 'html', ['html'], ['.html', '.htm', '.xhtml', '.hta'], { prolog: [{ re: /^<!doctype\b/i, maxLine: 1 }] });
d('XML', 'html', 'html', ['xml', 'xsl'], ['.xml', '.xsl', '.xslt', '.xsd', '.wsdl', '.xaml', '.csproj', '.fsproj', '.vbproj', '.vcxproj', '.props', '.targets', '.resx']);
d('Markdown', 'html', 'generic', ['markdown'], ['.md', '.markdown'], { frontMatter: true });
d('EJS', 'erb', 'html', ['ejs'], ['.ejs']);
d('ERB', 'erb', 'html', ['erb', 'html.erb'], ['.erb', '.rhtml']);
d('Jinja / Twig / Nunjucks', 'jinja', 'html', ['jinja', 'jinja-html', 'django-html', 'twig', 'nunjucks'], ['.j2', '.jinja', '.jinja2', '.njk', '.twig', '.djhtml']);
d('Handlebars', 'hbs', 'html', ['handlebars'], ['.hbs', '.handlebars']);
d('Razor', 'razor', 'html', ['razor', 'aspnetcorerazor'], ['.cshtml', '.razor', '.vbhtml']);
d('JSP', 'jsp', 'html', ['jsp'], ['.jsp', '.jspx']);
d('Liquid', 'liquid', 'html', ['liquid'], ['.liquid']);
d('Blade', 'blade', 'html', ['blade'], ['.blade.php']);
d('Pug', 'pug', 'html', ['pug', 'jade'], ['.pug', '.jade']);
d('Haml', 'haml', 'html', ['haml'], ['.haml']);
d('CSS', 'c', 'css', ['css'], ['.css', '.pcss', '.postcss', '.wxss'], { prolog: [CHARSET] });
d('SCSS', 'slash', 'css', ['scss'], ['.scss'], { prolog: [CHARSET] });
d('Sass', 'slash', 'css', ['sass'], ['.sass']);
d('Less', 'slash', 'css', ['less'], ['.less'], { prolog: [CHARSET] });
d('Stylus', 'slash', 'css', ['stylus'], ['.styl', '.stylus']);
d('QML', 'slash', 'js', ['qml'], ['.qml']);
d('LaTeX', 'percent', 'tex', ['latex', 'tex', 'bibtex'], ['.tex', '.sty', '.ltx', '.bib'], { prolog: [{ re: /^%&/, maxLine: 0 }] });
d('Mermaid', 'percent2', 'generic', ['mermaid'], ['.mmd', '.mermaid']);
d('PlantUML', 'apos', 'generic', ['plantuml'], ['.puml', '.plantuml', '.pu']);
d('Graphviz DOT', 'slash', 'generic', ['dot', 'graphviz'], ['.dot', '.gv']);

// ---- Data, schemas and queries ---------------------------------------------------------------
d('SQL', 'dashes', 'sql', ['sql', 'mysql', 'pgsql', 'plsql', 'postgres', 'tsql'], ['.sql', '.psql', '.pgsql', '.plsql', '.pls', '.pks', '.pkb', '.tsql', '.hql', '.cql', '.pig']);
d('GraphQL', 'hash', 'generic', ['graphql'], ['.graphql', '.gql', '.graphqls']);
d('SPARQL', 'hash', 'generic', ['sparql'], ['.rq', '.sparql']);
d('Protocol Buffers', 'slash', 'generic', ['proto', 'proto3'], ['.proto']);
d('Thrift', 'slash', 'generic', ['thrift'], ['.thrift']);
d("Cap'n Proto", 'hash', 'generic', ['capnp'], ['.capnp']);
d('FlatBuffers', 'slash', 'generic', ['flatbuffers'], ['.fbs']);
d('Prisma', 'slash', 'generic', ['prisma'], ['.prisma']);
d('Smithy', 'slash', 'generic', ['smithy'], ['.smithy']);
d('TypeSpec', 'slash', 'generic', ['typespec'], ['.tsp']);

// ---- Configuration as code ------------------------------------------------------------------
d('YAML', 'hash', 'yaml', ['yaml', 'github-actions-workflow'], ['.yml', '.yaml', '.sls']);
d('TOML', 'hash', 'ini', ['toml'], ['.toml']);
d('INI', 'semi', 'ini', ['ini'], ['.ini']);
d('Properties', 'hash', 'ini', ['properties'], ['.properties']);
d('Terraform', 'hash', 'generic', ['terraform', 'tf'], ['.tf', '.tfvars']);
d('HCL', 'hash', 'generic', ['hcl'], ['.hcl', '.nomad']);
d('Nix', 'hash', 'generic', ['nix'], ['.nix']);
d('Rego', 'hash', 'generic', ['rego'], ['.rego']);
d('Jsonnet', 'slash', 'generic', ['jsonnet'], ['.jsonnet', '.libsonnet']);
d('CUE', 'slash', 'generic', ['cue'], ['.cue']);
d('Starlark / Bazel', 'hash', 'py', ['starlark', 'bazel'], ['.bzl', '.star', '.sky'], {
  files: ['build', 'build.bazel', 'workspace', 'workspace.bazel', 'module.bazel'],
});
d('Dockerfile', 'hash', 'docker', ['dockerfile'], ['.dockerfile'], {
  files: ['dockerfile', 'containerfile'],
  prolog: [{ re: /^#\s*(?:syntax|escape|check)\s*=/i, maxLine: 3 }],
});
d('Makefile', 'hash', 'make', ['makefile'], ['.mk', '.mak', '.make', '.makefile'], { files: ['makefile', 'gnumakefile', 'bsdmakefile'] });
d('CMake', 'hash', 'make', ['cmake'], ['.cmake'], { files: ['cmakelists.txt'] });
d('Ninja', 'hash', 'make', ['ninja'], ['.ninja']);
d('Meson', 'hash', 'py', ['meson'], [], { files: ['meson.build', 'meson_options.txt'] });
d('Just', 'hash', 'make', ['just'], ['.just'], { files: ['justfile', '.justfile'] });
d('Automake', 'hash', 'make', ['automake'], ['.am']);
d('RPM Spec', 'hash', 'generic', ['rpmspec'], ['.spec']);
d('Qt Project', 'hash', 'make', ['qmake'], ['.pri']);
d('Kconfig', 'hash', 'generic', ['kconfig'], [], { files: ['kconfig'] });


// ---- More languages (comment syntax verified per language; ambiguous ones are left out) -------
d('Arduino', 'c', 'c', ['arduino'], ['.ino']);
d('Processing', 'c', 'jvm', ['processing'], ['.pde']);
d('AspectJ', 'c', 'jvm', ['aspectj'], ['.aj']);
d('Beanshell', 'c', 'jvm', ['beanshell'], ['.bsh']);
d('Ceylon', 'c', 'jvm', ['ceylon'], ['.ceylon']);
d('Concurnas', 'c', 'jvm', ['concurnas'], ['.conc']);
d('Cyclone', 'c', 'c', ['cyclone'], ['.cyc']);
d('Dyvil', 'c', 'jvm', ['dyvil'], ['.dyv']);
d('Go+', 'c', 'go', ['goplus'], ['.gop']);
d('Gosu', 'c', 'jvm', ['gosu'], ['.gosu', '.gs']);
d('Kojo', 'c', 'jvm', ['kojo'], ['.kojo']);
d('Vala / Genie', 'c', 'jvm', ['vala'], ['.vala', '.vapi']);
d('Pike', 'c', 'jvm', ['pike'], ['.pike']);
d('Mint', 'c', 'jvm', ['mint'], ['.mint']);
d('Opa', 'c', 'jvm', ['opa'], ['.opa']);
d('X10', 'c', 'jvm', ['x10'], ['.x10']);
d('X++', 'c', 'jvm', ['xpp'], ['.xpp']);
d('NXC', 'c', 'c', ['nxc'], ['.nxc']);
d('NWScript', 'slash', 'c', ['nwscript'], ['.nss']);
d('Jolie', 'c', 'jvm', ['jolie'], ['.ol']);
d('TTCN-3', 'c', 'generic', ['ttcn3'], ['.ttcn', '.ttcn3']);
d('Promela', 'c', 'c', ['promela'], ['.pml']);
d('PL/I', 'c', 'generic', ['pli'], ['.pl1', '.pli']);
d('BC', 'c', 'generic', ['bc'], ['.bc']);
d('Maxima', 'c', 'generic', ['maxima'], ['.max', '.maxima']);
d('SystemTap', 'c', 'c', ['systemtap'], ['.stp']);
d('Neko', 'c', 'generic', ['neko'], ['.neko']);
d('HLA', 'c', 'asm', ['hla'], ['.hla']);
d('Bicep', 'slash', 'generic', ['bicep'], ['.bicep']);
d('Cypher', 'slash', 'generic', ['cypher'], ['.cypher']);
d('QuakeC', 'slash', 'c', ['quakec'], ['.qc']);
d('Q#', 'slash', 'csharp', ['qsharp'], ['.qs']);
d('LSL', 'slash', 'c', ['lsl'], ['.lsl']);
d('MEL', 'slash', 'c', ['mel'], ['.mel']);
d('Modelica', 'slash', 'generic', ['modelica'], ['.mo']);
d('Rust Object Notation', 'slash', 'generic', ['ron'], ['.ron']);
d('Mojom', 'slash', 'generic', ['mojom'], ['.mojom']);
d('ArkTS', 'c', 'js', ['arkts'], ['.ets']);
d('Aardio', 'slash', 'generic', ['aardio'], ['.aardio']);
d('Amber', 'slash', 'generic', ['amber'], ['.ab']);
d('Ante', 'slash', 'generic', ['ante'], ['.ante']);
d('Bosque', 'slash', 'generic', ['bosque'], ['.bsq']);
d('Cadence', 'slash', 'generic', ['cadence'], ['.cdc']);
d('daScript', 'slash', 'generic', ['dascript'], ['.das']);
d('Dylan', 'slash', 'generic', ['dylan'], ['.dl', '.dylan']);
d('DreamMaker', 'slash', 'generic', ['dreammaker'], ['.dm', '.dme']);
d('Dictu', 'slash', 'generic', ['dictu'], ['.du']);
d('Elena', 'slash', 'generic', ['elena'], ['.elena']);
d('Falcon', 'slash', 'generic', ['falcon'], ['.fal']);
d('Fantom', 'slash', 'jvm', ['fantom'], ['.fan']);
d('Flix', 'slash', 'generic', ['flix'], ['.flix']);
d('Felix', 'slash', 'generic', ['felix'], ['.flx']);
d('Frink', 'slash', 'generic', ['frink'], ['.frink']);
d('GAML', 'slash', 'generic', ['gaml'], ['.gaml']);
d('Gravity', 'slash', 'generic', ['gravity'], ['.gravity']);
d('Holy C', 'slash', 'c', ['holyc'], ['.hc']);
d('Clean', 'slash', 'func', ['clean'], ['.icl', '.dcl']);
d('Io', 'slash', 'generic', ['io'], ['.io']);
d('ICI', 'slash', 'generic', ['ici'], ['.ici']);
d('Ink', 'slash', 'generic', ['ink'], ['.ink']);
d('Jakt', 'slash', 'rust', ['jakt'], ['.jakt']);
d('Koka', 'slash', 'func', ['koka'], ['.kk']);
d('Kitten', 'slash', 'generic', ['kitten'], ['.ktn']);
d('Lasso', 'slash', 'generic', ['lasso'], ['.lasso']);
d('Latino', 'slash', 'generic', ['latino'], ['.lat']);
d('Lisaac / Cotowali', 'slash', 'generic', ['lisaac'], ['.li']);
d('Myrddin', 'slash', 'generic', ['myrddin'], ['.myr']);
d('Quorum', 'slash', 'generic', ['quorum'], ['.quorum']);
d('Ring', 'slash', 'generic', ['ring'], ['.ring']);
d('Roy', 'slash', 'js', ['roy'], ['.roy']);
d('Rune', 'slash', 'rust', ['rune'], ['.rn']);
d('RiveScript', 'slash', 'generic', ['rivescript'], ['.rive']);
d('SPWN', 'slash', 'generic', ['spwn'], ['.spwn']);
d('Tengo', 'slash', 'generic', ['tengo'], ['.tengo']);
d('Umka', 'slash', 'generic', ['umka'], ['.um']);
d('Vale', 'slash', 'generic', ['vale'], ['.vale']);
d('Virgil', 'slash', 'generic', ['virgil'], ['.v3']);
d('Whiley', 'slash', 'generic', ['whiley'], ['.whiley']);
d('Wren', 'slash', 'generic', ['wren'], ['.wren']);
d('WurstScript', 'slash', 'generic', ['wurst'], ['.wurst']);
d('Xtal', 'slash', 'generic', ['xtal'], ['.xtal']);
d('BCPL', 'slash', 'c', ['bcpl'], ['.bcl']);
d('Ć', 'slash', 'c', ['cito'], ['.ci']);
d('Scilab', 'slash', 'generic', ['scilab'], ['.sce', '.sci', '.scilab']);
d('Mozart / Oz', 'percent', 'generic', ['oz'], ['.oz']);
d('LilyPond', 'percent', 'generic', ['lilypond'], ['.ly', '.ily']);
d('Logtalk', 'percent', 'generic', ['logtalk'], ['.lgt']);
d('CLU', 'percent', 'generic', ['clu'], ['.clu']);
d('Cuneiform', 'percent', 'generic', ['cuneiform'], ['.cfl']);
d('PostScript', 'percent', 'generic', ['postscript'], ['.ps'], { prolog: [{ re: /^%!/, maxLine: 0 }] });
d('Beta', 'paren', 'generic', ['beta'], ['.bet']);
d('F*', 'paren', 'func', ['fstar'], ['.fst', '.fsti']);
d('Modula-3', 'paren', 'generic', ['modula3'], ['.m3', '.i3']);
d('Oberon', 'paren', 'generic', ['oberon'], ['.obn', '.ob2']);
d('Zonnon', 'paren', 'generic', ['zonnon'], ['.znn']);
d('Curry', 'dashes', 'func', ['curry'], ['.curry']);
d('Egison', 'dashes', 'func', ['egison'], ['.egi']);
d('Eiffel', 'dashes', 'generic', ['eiffel'], ['.eiff']);
d('HyperTalk', 'dashes', 'generic', ['hypertalk'], ['.ht']);
d('MaxScript', 'dashes', 'generic', ['maxscript'], ['.ms']);
d('Moonscript', 'dashes', 'lua', ['moonscript'], ['.moon']);
d('Nelua', 'dashes', 'lua', ['nelua'], ['.nelua']);
d('NetRexx', 'dashes', 'generic', ['netrexx'], ['.nrx']);
d('occam', 'dashes', 'generic', ['occam'], ['.occam']);
d('ParaSail', 'dashes', 'generic', ['parasail'], ['.psi']);
d('Alda', 'hash', 'generic', ['alda'], ['.alda']);
d('ArkScript', 'hash', 'generic', ['arkscript'], ['.ark']);
d('Avisynth', 'hash', 'generic', ['avisynth'], ['.avs', '.avsi']);
d('Boo', 'hash', 'py', ['boo'], ['.boo']);
d('CFEngine', 'hash', 'generic', ['cfengine'], ['.cf']);
d('Cobra', 'hash', 'py', ['cobra'], ['.cobra']);
d('Coconut', 'hash', 'py', ['coconut'], ['.coco']);
d('Dc', 'hash', 'generic', ['dc'], ['.dc']);
d('Elvish', 'hash', 'shell', ['elvish'], ['.elv']);
d('Erg', 'hash', 'py', ['erg'], ['.er']);
d('Fancy', 'hash', 'ruby', ['fancy'], ['.fy']);
d('Gentoo Ebuild', 'hash', 'shell', ['ebuild'], ['.ebuild', '.eclass']);
d('Golo', 'hash', 'generic', ['golo'], ['.golo']);
d('Icon / Unicon', 'hash', 'generic', ['icon', 'unicon'], ['.icn']);
d('IcedCoffeeScript', 'hash', 'js', ['icedcoffeescript'], ['.ics']);
d('Kv', 'hash', 'generic', ['kv'], ['.kv']);
d('Magik', 'hash', 'generic', ['magik'], ['.magik']);
d('Minecraft Function', 'hash', 'generic', ['mcfunction'], ['.mcfunction']);
d('Monte', 'hash', 'generic', ['monte'], ['.mt']);
d('Nit', 'hash', 'generic', ['nit'], ['.nit']);
d('Pyret', 'hash', 'generic', ['pyret'], ['.arr']);
d('RatFor', 'hash', 'generic', ['ratfor'], ['.ratfor']);
d('Ride', 'hash', 'generic', ['ride'], ['.ride']);
d('Robot Framework', 'hash', 'generic', ['robotframework'], ['.robot']);
d('Seed7', 'hash', 'generic', ['seed7'], ['.sd7', '.s7i']);
d('Zimbu', 'hash', 'generic', ['zimbu'], ['.zu']);
d('VRML', 'hash', 'generic', ['vrml'], ['.wrl']);
d('Arturo', 'semi', 'generic', ['arturo'], ['.art']);
d('Blitz3D', 'semi', 'generic', ['blitz3d'], ['.bb']);
d('CLIPS', 'semi', 'lisp', ['clips'], ['.clips']);
d('HSP', 'semi', 'generic', ['hsp'], ['.hsp']);
d('Ioke', 'semi', 'lisp', ['ioke'], ['.ik']);
d('Logo', 'semi', 'generic', ['logo'], ['.lg', '.logo']);
d('mIRC Script', 'semi', 'generic', ['mirc'], ['.mrc']);
d('PureBasic', 'semi', 'generic', ['purebasic'], ['.pb', '.pbi']);
d('Rebol / Red', 'semi', 'generic', ['rebol', 'red'], ['.reb', '.rebol', '.red', '.r3']);
d('Factor', 'bang', 'generic', ['factor'], ['.factor']);
d('Inform', 'bang', 'generic', ['inform'], ['.inform', '.inf']);
d('LotusScript', 'apos', 'generic', ['lotusscript'], ['.lss']);
d('VBA', 'apos', 'generic', ['vba'], ['.vba']);
d('RealBasic', 'apos', 'generic', ['realbasic'], ['.realbasic', '.rbbas']);
d('BASIC', 'apos', 'generic', ['basic', 'freebasic'], ['.bas', '.bi'], { prolog: [{ re: /^Attribute\s+VB_/i, maxLine: 5 }] });
d('ABAP', 'star', 'generic', ['abap'], ['.abap']);
d('xBase (Clipper/Harbour/FoxPro)', 'star', 'generic', ['xbase', 'clipper', 'harbour'], ['.prg', '.ch']);
d('APL', 'apl', 'generic', ['apl'], ['.apl', '.dyalog']);
d('LOLCODE', 'lol', 'generic', ['lolcode'], ['.lol']);
d('J', 'nb', 'generic', ['j'], ['.ijs']);
d('M4', 'dnl', 'generic', ['m4'], ['.m4']);
d('MXML', 'html', 'html', ['mxml'], ['.mxml']);
d('XUL', 'html', 'html', ['xul'], ['.xul']);
d('WML', 'html', 'html', ['wml'], ['.wml']);
d('AIML', 'html', 'html', ['aiml'], ['.aiml']);
d('OpenLaszlo', 'html', 'html', ['openlaszlo'], ['.lzx']);

// ---------------------------------------------------------------------------------------------

const GLOBAL_PROLOG: readonly PrologRule[] = [
  { re: /^\s*#!(?!\[)/, maxLine: 1 },
  { re: /^\s*<\?xml\b/i, maxLine: 0 },
];

/** Python and Ruby style encoding cookies (must stay on line 1 or 2). */
const CODING_COOKIE: PrologRule = { re: /^[ \t\f]*#.*?coding[:=][ \t]*[-\w.]+/, maxLine: 1 };

const specs: LanguageSpec[] = defs.map((def) => {
  const style = STYLES[def.style];
  const prolog = [...GLOBAL_PROLOG, ...(style.id === 'hash' ? [CODING_COOKIE] : []), ...(def.prolog ?? [])];
  return {
    key: def.name.toLowerCase(),
    name: def.name,
    style,
    family: def.family,
    prolog,
    requireFirst: def.requireFirst,
    skipIfFirstLine: def.skipIfFirstLine,
    frontMatter: def.frontMatter,
  };
});

const byId = new Map<string, LanguageSpec>();
const byExt = new Map<string, LanguageSpec>();
const byFile = new Map<string, LanguageSpec>();
defs.forEach((def, index) => {
  const spec = specs[index];
  def.ids.forEach((id) => byId.set(id.toLowerCase(), spec));
  def.exts.forEach((ext) => byExt.set(ext.toLowerCase(), spec));
  (def.files ?? []).forEach((file) => byFile.set(file.toLowerCase(), spec));
});

const byKey = new Map(specs.map((spec) => [spec.key, spec] as const));

/** Languages added by the user through the `yoCode.customLanguages` setting; they win over built-ins. */
const customByExt = new Map<string, LanguageSpec>();
const customByFile = new Map<string, LanguageSpec>();

export interface CustomLanguageEntry {
  /** ".ext" or an exact file name. */
  match: string;
  /** Comment syntax: a line prefix such as // # or --, or two tokens (open then close) for block comments. */
  comment: string;
}

/** Replaces the user-defined languages. Returns the entries that could not be used. */
export function setCustomLanguages(entries: readonly CustomLanguageEntry[]): CustomLanguageEntry[] {
  customByExt.clear();
  customByFile.clear();
  const rejected: CustomLanguageEntry[] = [];
  for (const entry of entries) {
    const match = typeof entry?.match === 'string' ? entry.match.trim().toLowerCase() : '';
    const style = typeof entry?.comment === 'string' ? parseCustomComment(entry.comment) : null;
    if (!match || !style) {
      rejected.push(entry);
      continue;
    }
    const spec: LanguageSpec = { key: `custom:${match}`, name: `Custom (${match})`, style, family: 'generic', prolog: GLOBAL_PROLOG };
    (match.startsWith('.') ? customByExt : customByFile).set(match, spec);
  }
  return rejected;
}

/** Interpreter name (from a shebang) to language. */
const SHEBANG: Record<string, string> = {
  python: 'python', python2: 'python', python3: 'python', pypy: 'python', pypy3: 'python',
  bash: 'shell', sh: 'shell', zsh: 'shell', ksh: 'shell', dash: 'shell', ash: 'shell', csh: 'shell', tcsh: 'shell', busybox: 'shell',
  fish: 'fish', ruby: 'ruby', perl: 'perl', raku: 'raku', node: 'javascript', nodejs: 'javascript', deno: 'typescript',
  bun: 'javascript', 'ts-node': 'typescript', tsx: 'typescript', php: 'php', lua: 'lua', luajit: 'lua', awk: 'awk', gawk: 'awk',
  mawk: 'awk', tclsh: 'tcl', wish: 'tcl', expect: 'expect', rscript: 'r', julia: 'julia', elixir: 'elixir', escript: 'erlang',
  groovy: 'groovy', kotlin: 'kotlin', pwsh: 'powershell', powershell: 'powershell', make: 'makefile', guile: 'scheme', racket: 'racket',
  sbcl: 'common lisp', clisp: 'common lisp', ocaml: 'ocaml', swift: 'swift', dart: 'dart', nim: 'nim', crystal: 'crystal',
  osascript: 'applescript', nu: 'nushell', jq: 'jq', sed: 'sed', gnuplot: 'gnuplot', scala: 'scala', ammonite: 'scala', runghc: 'haskell', stack: 'haskell',
};

const OBJC_HINT = /^\s*#\s*(?:import|include)\b|@(?:interface|implementation|protocol|class|property|end)\b/m;
const COQ_HINT = /\b(?:Require\s+Import|Theorem|Lemma|Definition|Inductive|Fixpoint|Proof)\b/;
const PERL_HINT = /^\s*use\s+(?:strict|warnings|v?5)\b|^\s*sub\s+\w+|\bmy\s+[$@%]|^#!.*perl/m;

const LISP_HINT = /\(\s*(?:defun|defvar|defparameter|defmacro|defpackage|in-package|defclass|defmethod|let\*?|setf|format)\b/i;

const AMBIGUOUS = new Set(['.m', '.v', '.pl', '.t', '.cl']);

function find(name: string): LanguageSpec {
  const spec = byKey.get(name.toLowerCase());
  if (!spec) {
    throw new Error(`Unknown language ${name}`);
  }
  return spec;
}

function resolveAmbiguous(ext: string, text: string): LanguageSpec | null {
  switch (ext) {
    case '.m':
      return OBJC_HINT.test(text) ? find('Objective-C') : find('MATLAB');
    case '.v':
      return COQ_HINT.test(text) ? find('Coq') : find('Verilog');
    case '.pl':
      return PERL_HINT.test(text) || !/:-/.test(text) ? find('Perl') : find('Prolog');
    case '.t':
      return PERL_HINT.test(text) ? find('Perl') : null;
    case '.cl':
      return LISP_HINT.test(text) ? find('Common Lisp') : find('OpenCL');
    default:
      return null;
  }
}

function fromShebang(firstLine: string): LanguageSpec | null {
  const match = /^#!\s*(\S+)(?:\s+(?:-\S+\s+)*(\S+))?/.exec(firstLine);
  if (!match) {
    return null;
  }
  let interpreter = path.posix.basename(match[1]);
  if (interpreter === 'env' && match[2]) {
    interpreter = path.posix.basename(match[2]);
  }
  interpreter = interpreter.toLowerCase();
  const key = SHEBANG[interpreter] ?? SHEBANG[interpreter.replace(/[\d.]+$/, '')];
  return key ? byKey.get(key) ?? byId.get(key) ?? null : null;
}

/** Extensions to try for a file name, longest first: "a.blade.php" -> ".blade.php", ".php". */
function extensionCandidates(base: string): string[] {
  const out: string[] = [];
  let idx = base.indexOf('.', 1);
  while (idx !== -1) {
    out.push(base.slice(idx));
    idx = base.indexOf('.', idx + 1);
  }
  return out;
}

/**
 * Decides which language a file is written in. Returns null when the file is
 * not a supported programming language.
 */
export function resolveLanguage(fsPath: string, languageId: string | undefined, getText: () => string): LanguageSpec | null {
  const base = baseName(fsPath).toLowerCase();

  const customFile = customByFile.get(base);
  if (customFile) {
    return customFile;
  }
  for (const ext of extensionCandidates(base)) {
    const custom = customByExt.get(ext);
    if (custom) {
      return custom;
    }
  }

  // Compound extensions first (".blade.php" must win over ".php").
  for (const ext of extensionCandidates(base)) {
    if (ext.includes('.', 1)) {
      const compound = byExt.get(ext);
      if (compound) {
        return compound;
      }
    }
  }

  const ext = extName(base);
  if (ext === '.ts') {
    // Qt translation files are XML with a .ts extension.
    const head = getText().slice(0, 200).trimStart();
    if (head.startsWith('<?xml') || head.startsWith('<!DOCTYPE TS')) {
      return null;
    }
  }

  if (languageId) {
    const byLang = byId.get(languageId.toLowerCase());
    if (byLang) {
      return byLang;
    }
  }

  const named = byFile.get(base);
  if (named) {
    return named;
  }
  if (AMBIGUOUS.has(ext)) {
    const resolved = resolveAmbiguous(ext, getText());
    if (resolved) {
      return resolved;
    }
  }
  const byExtension = byExt.get(ext);
  if (byExtension) {
    return byExtension;
  }

  // Extension-less (or unknown) scripts: look at the shebang.
  const text = getText();
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? 200 : text.indexOf('\n')).replace(/^\uFEFF/, '').trim();
  return fromShebang(firstLine);
}

/** Cheap check used before opening files (workspace scans): does the name look supported? */
export function hasKnownName(fsPath: string): boolean {
  const base = baseName(fsPath).toLowerCase();
  if (byFile.has(base) || customByFile.has(base)) {
    return true;
  }
  return (
    extensionCandidates(base).some((ext) => byExt.has(ext) || customByExt.has(ext)) || AMBIGUOUS.has(extName(base))
  );
}

export function allLanguages(): readonly LanguageSpec[] {
  return specs;
}

export function languageDefinitions(): ReadonlyArray<{ name: string; style: string; exts: string[]; files: string[]; ids: string[] }> {
  return defs.map((def) => ({ name: def.name, style: def.style, exts: def.exts, files: def.files ?? [], ids: def.ids }));
}

export function extensionCount(): number {
  return byExt.size + AMBIGUOUS.size;
}
