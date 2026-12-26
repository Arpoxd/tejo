// En GitHub, escribe la lista de reglas con su resultado en el resumen de la ejecución,
// para leerla sin abrir los logs. Fuera de GitHub no hace nada.
const fs = require('node:fs');

module.exports = class Resumen {
  onBegin(config, suite) { this.suite = suite; }

  onEnd() {
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (!file) return;
    const tests = this.suite.allTests();
    const passed = tests.filter((t) => t.outcome() === 'expected').length;
    const lines = ['# Reglas del juego', '', `**${passed} de ${tests.length} pruebas pasan.**`];
    let group;
    for (const t of tests) {
      if (t.parent.title !== group) lines.push('', `## ${group = t.parent.title}`, '');
      if (t.outcome() === 'expected') { lines.push(`- ✅ ${t.title}`); continue; }
      const last = t.results.at(-1);
      const why = last?.error?.message?.replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0];
      lines.push(last && last.status !== 'skipped' ? `- ❌ **${t.title}**${why ? `: ${why}` : ''}` : `- ⚠️ ${t.title}: no se ejecutó`);
    }
    fs.appendFileSync(file, lines.join('\n') + '\n');
  }
};
