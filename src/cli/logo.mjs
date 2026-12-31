const orange = '\x1b[38;5;202m';
const red = '\x1b[38;5;196m';
const grey = '\x1b[38;5;245m';
const white = '\x1b[1;37m';
const reset = '\x1b[0m';

const compact = [
  ' ▄▀█ █   █▀▀ █▀█   █▀▀ █▀▄ █▄▀',
  ' █▀█ █▄▄ █▄█ █▄█   █▄▄ █▄▀ █ █',
];

const full = [
  '  █████╗   ██╗      ██████╗   ██████╗   ██████╗  ██████╗  ██╗  ██╗',
  '  ██╔══██╗ ██║      ██╔════╝  ██╔═══██╗ ██╔════╝ ██╔══██╗ ██║ ██╔╝',
  '  ███████║ ██║      ██║  ███╗ ██║   ██║ ██║      ██║  ██║ █████╔╝',
  '  ██╔══██║ ██║      ██║   ██║ ██║   ██║ ██║      ██║  ██║ ██╔═██╗',
  '  ██║  ██║ ███████╗ ╚██████╔╝ ╚██████╔╝ ╚██████╗ ██████╔╝ ██║  ██╗',
  '  ╚═╝  ╚═╝ ╚══════╝ ╚═════╝   ╚═════╝   ╚═════╝  ╚═════╝  ╚═╝  ╚═╝',
];

function colorLine(line, split) {
  if (line.length >= split) {
    return orange + line.slice(0, split) + reset + white + line.slice(split) + reset;
  }
  return orange + line + reset;
}

export function banner(options = {}) {
  const cols = options.columns || process.stdout.columns || 80;
  const useFull = cols >= 84 && !options.compact;
  const lines = useFull ? full : compact;
  const split = useFull ? 40 : 18; // "ALGO" block ends before "CDK" block
  const colored = lines.map((l) => colorLine(l, split)).join('\n');

  const title = useFull
    ? orange + ' A L G O' + reset + white + 'C D K' + reset + grey + '  ▸  Indicator SDK' + reset
    : orange + ' ALGO' + reset + white + 'CDK' + reset + grey + '  ▸  Indicator SDK' + reset;
  const sub = grey + '  Build pure-JS indicators for Algocdk' + reset;

  return `\n${colored}\n${title}\n${sub}\n`;
}

export function bannerText() {
  // Plain text for non-TTY/README contexts.
  return compact.join('\n');
}
