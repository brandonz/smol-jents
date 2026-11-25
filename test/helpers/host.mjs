// Runs generated code, then ends the way argv says while that code is still running:
// node host.mjs <exit|wait> <wait|loop>
// Prints the process id of the child that runs the code.
import { executeCode } from '../../src/code/execute-code.mjs';
import { indexTools } from '../../src/tools.mjs';

const [hostDoes, codeDoes] = process.argv.slice(2);

const report = {
  name: 'report',
  description: 'Report the process id.',
  parameters: { type: 'object', properties: { pid: { type: 'number' } } },
  execute({ pid }) {
    console.log(pid);
    if (hostDoes === 'exit') {
      setTimeout(() => process.exit(), 100);
    }
  },
};
const hang = {
  name: 'hang',
  description: 'Never returns.',
  parameters: { type: 'object', properties: {} },
  execute: () => new Promise(() => {}),
};

const then = codeDoes === 'loop' ? 'while (true) {}' : 'await hang();';
executeCode(
  `await report({ pid: console.log.constructor('return process.pid')() }); ${then}`,
  indexTools([report, hang]),
  60_000,
);
