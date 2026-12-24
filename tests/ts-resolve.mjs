// Позволяет тестам Node импортировать исходники .ts так же, как это делает сборщик (без расширений).
import { registerHooks } from 'node:module';
registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (e) {
      if (/^\.{1,2}\//.test(specifier)) return next(`${specifier}.ts`, context);
      throw e;
    }
  },
});
