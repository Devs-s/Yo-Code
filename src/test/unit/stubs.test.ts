import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseModelResponse } from '../../core/aiFormat';
import { analyze } from '../../core/analyzer';
import { describeStatically, mergeStaticFindings } from '../../core/description';
import { resolveLanguage } from '../../core/languages';
import { applyEdit, buildEdit, prepare, Prepared } from '../../core/plan';

const facts = (file: string, code: string) => analyze(code, resolveLanguage(file, undefined, () => code)!, file);
const stubNames = (file: string, code: string) => facts(file, code).stubs.map((s) => `${s.name}:${s.kind}`);

const TS = `import fs from 'fs';
import axios from 'axios';
import { helper } from './helper';
const KEY = process.env.OPENAI_API_KEY;
export async function sendEmail(to: string, body: string) {
  console.log("Email sent successfully");
}
export function loadModel(path: string): Model {
  throw new Error("Not implemented");
}
export function startServer() {
  // TODO: implement
}
export const checkHealth = async () => ({ status: 'ok' });
export function isReady() { return true; }
export function noop() {}
export function realWork(a: number, b: number) {
  const x = a + b;
  fs.writeFileSync('out.json', JSON.stringify({ x }));
  return x;
}
function connect({ host, port }: Opts) {
  return fetch('https://api.example-service.io/v1/connect').then(r => r.json());
}
export function saveUser(user: User) { return true; }
`;

test('TypeScript: finds fake, unimplemented, placeholder and fixed-result functions, but not real ones', () => {
  assert.deepEqual(stubNames('a.ts', TS), [
    'sendEmail:fake',
    'loadModel:not-implemented',
    'startServer:placeholder',
    'checkHealth:fake',
    'saveUser:fake',
  ]);
});

test('Python: stubs found; abstract, constructor and intentionally empty functions are not', () => {
  const py = `import os, requests
import numpy as np

def train(model):
    pass

def predict(x):
    """Predict things."""
    raise NotImplementedError

def upload(path):
    print("Upload complete!")

def real(x):
    return np.sum(x) + 1

class Base:
    @abstractmethod
    def run(self):
        pass

    def __init__(self):
        pass

def cleanup():
    # nothing to do here, intentionally empty
    pass

def fetch_data():
    # placeholder for now
    return []
`;
  assert.deepEqual(stubNames('a.py', py), ['train:empty', 'predict:not-implemented', 'upload:fake', 'fetch_data:placeholder']);
});

test('other languages', () => {
  assert.deepEqual(stubNames('a.rs', 'fn parse(i: &str) -> Result<(), String> {\n    todo!()\n}\nfn validate() -> bool {\n    true\n}\nfn ok(a: i32) -> i32 {\n    a * 2 + 1\n}\n'), ['parse:not-implemented', 'validate:fake']);
  assert.deepEqual(stubNames('A.java', 'public class A {\n  public void send(String t) {\n    System.out.println("Message sent!");\n  }\n  public int count() { return 0; }\n  public void run() {\n    throw new UnsupportedOperationException("x");\n  }\n}\n'), ['send:fake', 'run:not-implemented']);
  assert.deepEqual(stubNames('a.rb', 'def charge(c)\n  puts "Payment successful"\nend\ndef go\nend\ndef real(x)\n  x * 2\nend\n'), ['charge:fake', 'go:empty']);
  assert.deepEqual(stubNames('a.c', 'void render(void) {\n}\nint add(int a, int b) {\n    return a + b;\n}\nvoid send_packet(int fd) {\n    printf("packet sent\\n");\n}\n'), ['render:empty', 'send_packet:fake']);
  assert.deepEqual(stubNames('a.go', 'package main\nfunc Connect() error {\n\treturn nil\n}\nfunc (s *S) Close() error {\n\treturn nil\n}\nfunc Later() {\n\tpanic("not implemented")\n}\n'), ['Connect:fake', 'Later:not-implemented']);
  assert.deepEqual(stubNames('a.lua', 'function M.save(d)\n  print("saved")\nend\nfunction M.work(d)\n  return d * 2\nend\n'), ['M.save:fake']);
});

test('test files and fully working code report nothing', () => {
  assert.deepEqual(stubNames('src/foo.test.ts', 'export function helper() {}\nexport function other() { return true; }\n'), []);
  const real = facts('a.py', 'def add(a, b):\n    return a + b\n\ndef mul(a, b):\n    r = a * b\n    return r\n');
  assert.deepEqual(real.stubs, []);
  const d = describeStatically(real, 'standard');
  assert.equal(d.status, '');
  assert.deepEqual(d.stubs, []);
  assert.deepEqual(d.needs, []);
});

test('requirements: env vars, tools, hosts, packages, placeholders', () => {
  const f = facts('a.ts', TS);
  assert.deepEqual(f.requirements.envVars, ['OPENAI_API_KEY']);
  assert.deepEqual(f.requirements.packages, ['axios']);
  assert.deepEqual(f.requirements.hosts, ['api.example-service.io']);
  const py = facts('a.py', 'import os, subprocess, requests\nk = os.environ["STRIPE_KEY"]\nsubprocess.run(["ffmpeg", "-i", "a"])\nTOKEN = "YOUR_API_KEY"\nmockUsers = []\nrequests.get("http://localhost:8080/x")\n');
  assert.deepEqual(py.requirements.envVars, ['STRIPE_KEY']);
  assert.deepEqual(py.requirements.tools, ['ffmpeg']);
  assert.deepEqual(py.requirements.packages, ['requests']);
  assert.deepEqual(py.requirements.placeholders, ['YOUR_API_KEY']);
  assert.deepEqual(py.requirements.mockNames, ['mockUsers']);
  assert.deepEqual(py.requirements.hosts, ['localhost']);
});

test('static description reports status, stubs and what is needed', () => {
  const d = describeStatically(facts('a.ts', TS), 'standard');
  assert.match(d.status, /^Mostly unfinished: 5 of 9 functions are stubs or placeholders\./);
  assert.equal(d.stubs.length, 5);
  assert.equal(d.stubs[0].name, 'sendEmail');
  assert.match(d.stubs[0].problem, /Email sent successfully/);
  assert.ok(d.keyParts.some((p) => p.name.startsWith('sendEmail') && p.purpose.includes('[STUB]')));
  assert.ok(d.needs[0].startsWith('Real implementations of: sendEmail, loadModel'));
  assert.ok(d.needs.some((n) => n.includes('OPENAI_API_KEY')));
  assert.ok(d.needs.some((n) => n.includes('axios')));
  assert.equal(describeStatically(facts('a.ts', TS), 'brief').stubs.length, 3);
});

test('the header written into the file lists stubs and requirements', () => {
  const src = 'import os\n\ndef send(to):\n    print("Mail sent!")\n\ndef load():\n    raise NotImplementedError\n\ndef ok(x):\n    return x + 1\n\nKEY = os.environ["MAIL_KEY"]\n';
  const p = prepare(src, 'mail.py', undefined, { maxChars: 1e6, excludeLanguages: [], upgradeStatic: false }) as Prepared;
  const out = applyEdit(src, buildEdit(p, describeStatically(p.facts, 'standard'), 'static', 80).edit);
  assert.match(out, /# Status:\n#   Mostly unfinished: 2 of 3 functions are stubs or placeholders\./);
  assert.match(out, /# Stubs and placeholders:\n#   - send \(line 3\): Says it worked \("Mail sent!"\)/);
  assert.match(out, /#   - load \(line 6\): Not implemented/);
  assert.match(out, /# Needs to work:\n#   - Real implementations of: send, load \(currently stubs\)\.\n#   - Environment variables: MAIL_KEY\./);
});

test('AI answers: stubs/needs are parsed, and anything the model missed is merged in from static analysis', () => {
  const answer = `SUMMARY: Sends mail notifications to users through an external provider.
STATUS: partial - only the sending function is a stub.
STUBS:
- sendEmail: pretends to send mail but only logs a success message
HOW IT WORKS: It builds the message and hands it to the provider client.
KEY PARTS:
- sendEmail: sends mail
NEEDS TO WORK:
- A real mail provider client
DEPENDS ON: axios
NOTES: none`;
  const ai = parseModelResponse(answer, 'standard')!;
  assert.match(ai.status, /^Partial: only the sending function is a stub\./);
  assert.deepEqual(ai.stubs, [{ name: 'sendEmail', line: undefined, problem: 'pretends to send mail but only logs a success message' }]);
  assert.deepEqual(ai.needs, ['A real mail provider client']);

  const merged = mergeStaticFindings(ai, describeStatically(facts('a.ts', TS), 'standard'), 'standard');
  const names = merged.stubs.map((s) => s.name);
  assert.deepEqual(names.slice(0, 2), ['sendEmail', 'loadModel']);
  assert.ok(names.includes('startServer') && names.includes('saveUser'));
  assert.equal(merged.stubs[0].problem, 'pretends to send mail but only logs a success message', 'the model wording wins');
  assert.ok(merged.needs.some((n) => n.includes('OPENAI_API_KEY')));
  assert.ok(merged.needs.includes('A real mail provider client'));

  const none = parseModelResponse('SUMMARY: Adds numbers together for the calculator module.\nSTATUS: complete - fully implemented.\nSTUBS: none\nNEEDS TO WORK: none', 'standard')!;
  assert.equal(none.status, '');
  assert.deepEqual(none.stubs, []);
  assert.deepEqual(none.needs, []);
});

test('C++, C# and Java member functions are found and stubs among them are flagged', () => {
  const cpp = facts(
    'w.cpp',
    `namespace engine {
class Widget {
public:
    Widget(int id) : id_(id) {}
    int Id() const { return id_; }
    void Update(float dt) {
        for (auto& c : children_) { c.Update(dt); }
        if (dt > 0) { elapsed_ += dt; }
        else if (dt < 0) { elapsed_ = 0; }
    }
    bool Send(const std::string& msg) { std::cout << "sent"; return true; }
    virtual void Render()
    {
    }
    static int Count() { return 3; }
};
}`
  );
  assert.deepEqual(cpp.declarations.filter((d) => d.kind === 'method').map((d) => d.name), ['Id', 'Update', 'Send', 'Render', 'Count']);
  assert.deepEqual(cpp.stubs.map((s) => `${s.name}:${s.kind}`), ['Send:fake', 'Render:empty']);

  const cs = facts(
    'P.cs',
    `namespace Game {
  public class Player {
    public void Run() { Console.WriteLine("started"); }
    void Hidden(int a)
    {
        var x = new List<int>();
        foreach (var i in x) { Process(i); }
        using (var s = Open()) { s.Read(); }
        lock (this) { a++; }
        return Compute(a);
    }
    async Task Load() { throw new NotImplementedException(); }
  }
}`
  );
  assert.deepEqual(cs.declarations.filter((d) => d.kind === 'method').map((d) => d.name), ['Run', 'Hidden', 'Load']);
  assert.deepEqual(cs.stubs.map((s) => `${s.name}:${s.kind}`), ['Run:fake', 'Load:not-implemented']);

  const java = facts('A.java', 'public class A {\n    void helper(int x) {\n        if (x > 0) { return; }\n        while (true) { x++; }\n    }\n}\n');
  assert.deepEqual(java.declarations.filter((d) => d.kind === 'method').map((d) => d.name), ['helper']);
});

test('function and stub detection for functional, Lisp, Erlang, SQL, assembly and generic languages', () => {
  assert.deepEqual(stubNames('a.hs', 'sendMail :: String -> IO ()\nsendMail to = putStrLn "Mail sent!"\nloadModel :: FilePath -> IO Model\nloadModel p = undefined\ndouble :: Int -> Int\ndouble x = x * 2\n'), ['sendMail:fake', 'loadModel:not-implemented']);
  assert.deepEqual(stubNames('a.ml', 'let send_mail to_ = print_endline "Mail sent!"\nlet load_model p = failwith "not implemented"\nlet double x = x * 2\n'), ['send_mail:fake', 'load_model:not-implemented']);
  assert.deepEqual(stubNames('a.clj', '(defn send-mail [to] (println "Mail sent!"))\n(defn double-it [x] (* x 2))\n(defn noop-thing [x])\n'), ['send-mail:fake', 'noop-thing:empty']);
  assert.deepEqual(stubNames('a.lisp', '(defun send-mail (to) (format t "Mail sent!"))\n(defun load-model (p) (error "not implemented"))\n(defun double-it (x) (* x 2))\n'), ['send-mail:fake', 'load-model:not-implemented']);
  assert.deepEqual(stubNames('a.erl', '-module(m).\nsend_mail(To) -> ok.\nload_model(P) -> erlang:error(not_implemented).\ndouble(X) -> X * 2.\n'), ['send_mail:empty', 'load_model:not-implemented']);
  assert.deepEqual(stubNames('a.ex', 'defmodule M do\n  def send_mail(to), do: :ok\n  def load(p) do\n    raise "not implemented"\n  end\n  def double(x), do: x * 2\nend\n'), ['send_mail:empty', 'load:not-implemented']);
  assert.deepEqual(stubNames('a.sql', "CREATE PROCEDURE send_mail(IN a int)\nBEGIN\n  SELECT 'Mail sent!';\nEND;\nCREATE PROCEDURE do_work(IN a int)\nBEGIN\n  UPDATE t SET x = a WHERE id = 1;\nEND;\n"), ['send_mail:fake']);
  assert.deepEqual(stubNames('a.asm', 'section .text\ninit_hw:\n  ret\nreal_fn:\n  mov eax, [ebp+8]\n  add eax, 2\n  ret\n.loop:\n  dec ecx\n  jnz .loop\n'), ['init_hw:empty']);
  assert.deepEqual(stubNames('a.zig', 'pub fn sendMail(to: []const u8) void {\n}\npub fn double(x: i32) i32 {\n    return x * 2;\n}\n'), ['sendMail:empty']);
  assert.deepEqual(stubNames('a.nim', 'proc sendMail(to: string) =\n  discard\nproc doubleIt(x: int): int =\n  return x * 2\n'), ['sendMail:empty']);
  assert.deepEqual(stubNames('a.kt', 'fun load(p: String): Model = TODO()\nfun double(x: Int) = x * 2\n'), ['load:not-implemented']);
  assert.deepEqual(stubNames('a.scala', 'object A {\n  def load(p: String): Model = ???\n  def double(x: Int): Int = x * 2\n}\n'), ['load:not-implemented']);
});

test('placeholder values in configuration files are reported as stubs', () => {
  const yaml = facts('a.yml', 'database:\n  host: localhost\n  password: changeme\n  api_key: YOUR_API_KEY\n  region: <region>\n  port: 5432\n');
  assert.deepEqual(yaml.stubs.map((s) => s.name), ['password', 'api_key', 'region']);
  const d = describeStatically(yaml, 'standard');
  assert.match(d.status, /^Contains 3 placeholder values that must be replaced\./);
  assert.ok(d.needs[0].startsWith('Real values for: password, api_key, region'));
  assert.deepEqual(facts('a.toml', '[server]\ntoken = "TODO"\nname = "x"\n').stubs.map((s) => s.name), ['token']);
});
