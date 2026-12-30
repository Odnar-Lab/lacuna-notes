/* Erkennt, ob eingefügter Text Quellcode ist, und rät die Sprache (für ```sprache). */
window.NW = window.NW || {};
(function (NW) {
  const LANGS = [
    ['php', /<\?php\b/],
    ['html', /^\s*<(!doctype html|html|head|body|div|span|script|style|table|ul|ol|form|section|a|p)\b[^>]*>/im],
    ['xml', /^\s*<\?xml\b|^\s*<[A-Za-z][\w:-]*(\s+[\w:-]+="[^"]*")*\s*>[\s\S]*<\/[A-Za-z][\w:-]*>\s*$/],
    ['bash', /^#!\/(usr\/)?bin\/(env )?(ba|z)?sh\b|^\s*(\$ |sudo |apt(-get)? |npm |yarn |pip3? |git |cd |ls |chmod |chown |curl |wget |docker |systemctl |export |echo |grep |sed |awk |mkdir |rm |cp |mv )/m],
    ['powershell', /^\s*(Get|Set|New|Remove|Invoke|Write)-[A-Z]\w+|\$env:\w+|^\s*param\s*\(/m],
    ['sql', /^\s*(SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+(TABLE|INDEX|VIEW)|ALTER\s+TABLE|DROP\s+TABLE|WITH)\b/im],
    ['python', /^\s*(def\s+\w+\s*\(|class\s+\w+(\(.*\))?:|import\s+\w+|from\s+[\w.]+\s+import\s|if __name__ == ['"]__main__['"]|print\()|^\s*(elif|except\b.*|with\s+.+)\s*:\s*$/m],
    ['go', /^\s*package\s+\w+\s*$|^\s*func\s+(\(\w+\s+\*?\w+\)\s*)?\w+\(|:=\s/m],
    ['rust', /^\s*(fn\s+\w+|let\s+mut\s|impl\s|use\s+\w+::|pub\s+(fn|struct|enum))/m],
    ['cpp', /^\s*#include\s*[<"]|std::|^\s*using\s+namespace\s/m],
    ['csharp', /^\s*(using\s+System|namespace\s+\w+|public\s+(static\s+)?(class|void|async)\b)|Console\.WriteLine/m],
    ['java', /^\s*(import\s+java\.|public\s+(static\s+)?(class|interface|void)\b|System\.out\.print|@Override)/m],
    ['typescript', /:\s*(string|number|boolean|any|void)\b|^\s*(interface|type)\s+\w+\s*(=|\{)|<[A-Z]\w*>\(/m],
    ['javascript', /^\s*(const|let|var)\s+\w+\s*=|=>\s*[{(]?|^\s*(async\s+)?function\s*\w*\s*\(|console\.\w+\(|require\(['"]|^\s*export\s+(default|const|function)|^\s*import\s.+\sfrom\s['"]/m],
    ['css', /^\s*[.#@]?[\w-][\w\s.#:>,~+\[\]="*-]*\{\s*$[\s\S]*?^\s*[\w-]+\s*:\s*[^;]+;/m],
    ['yaml', /^[A-Za-z_][\w-]*:\s*(\S.*)?$\n(^\s+[-\w].*$\n?|^[A-Za-z_][\w-]*:.*$\n?)+/m],
    ['ini', /^\[[\w .-]+\]\s*$\n^[\w.-]+\s*=/m],
  ];

  function jsonLike(t) {
    const x = t.trim();
    if (!/^[{[]/.test(x) || !/[}\]]$/.test(x)) return false;
    try {
      JSON.parse(x);
      return true;
    } catch {
      return false;
    }
  }

  function guessLang(t) {
    if (jsonLike(t)) return 'json';
    for (const [lang, re] of LANGS) if (re.test(t)) return lang;
    return '';
  }

  // Zeilen, die eher Fließtext/Markdown sind
  const PROSE = /^(\s*#{1,6}\s+\S|\s*[-*+]\s+\S|\s*\d+[.)]\s+\S|\s*>\s|\s*\[.*\]\(.*\)\s*$)/;
  const CODEISH = [
    /[;{}]\s*$/, // Zeilenende
    /^\s{2,}\S|^\t+\S/, // Einrückung
    /=>|==|!=|<=|>=|&&|\|\||::|->|\+\+|--\s*$|\+=|-=/,
    /\w\(.*\)/, // Funktionsaufruf
    /^\s*(if|for|while|else|elif|return|def|class|import|from|function|const|let|var|try|catch|switch|case|public|private|static|void|int|string|#include|package|SELECT|INSERT|UPDATE|DELETE|CREATE)\b/i,
    /^\s*(\/\/|\/\*|\*\/|#!|--\s|<!--)/, // Kommentare
    /^\s*[\w.$-]+\s*[:=]\s*\S+/, // Zuweisung / Schlüssel: Wert
    /<\/?[A-Za-z][\w:-]*(\s[^>]*)?>/, // Tags
    /^\s*(\$ |sudo |apt(-get)? |npm |npx |yarn |pip3? |git |cd |docker(-compose)? |curl |wget |chmod |chown |systemctl |export |mkdir |brew |cargo |go (run|build|get) )\S/, // Shell-Befehle
  ];

  /**
   * @returns {{lang:string}|null} null = kein Code
   * @param {string} text Inhalt der Zwischenablage
   * @param {string} hint Sprache vom Quell-Editor (z. B. VS Code), sonst ''
   */
  function detect(text, hint = '') {
    if (typeof text !== 'string') return null;
    const t = text.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '');
    if (!t || t.length > 500000) return null;
    if (/^\s*(```|~~~)/.test(t)) return null; // schon ein Code-Block
    const lines = t.split('\n').filter((l) => l.trim());
    if (hint) {
      // Quelle ist ein Code-Editor: mehrzeilig oder deutlich code-artig reicht
      if (lines.length >= 2 || CODEISH.slice(0, 5).some((re) => re.test(t))) return { lang: hint };
    }
    if (lines.length < 2) {
      // Einzeiler nur bei eindeutigen Befehlen/Syntax
      return /^\s*(\$ \S|sudo \S|git \S+|npm \S+|pip3? install|docker \S+|SELECT .+ FROM |#include\s*<|import \S+|from \S+ import |const \w+ =|def \w+\()/.test(t) && t.length > 8 ? { lang: guessLang(t) } : null;
    }
    const prose = lines.filter((l) => PROSE.test(l)).length;
    if (prose / lines.length > 0.4) return null; // sieht nach Markdown aus
    const hits = lines.filter((l) => CODEISH.some((re) => re.test(l))).length;
    const ratio = hits / lines.length;
    // Lange Fließtext-Zeilen ohne Syntax sind kein Code
    const avgLen = lines.reduce((n, l) => n + l.length, 0) / lines.length;
    const lang = guessLang(t);
    if (ratio >= 0.6 && !(avgLen > 110 && !lang)) return { lang };
    if (lang && ratio >= 0.4) return { lang };
    return null;
  }

  NW.codeDetect = { detect, guessLang };
})(window.NW);
