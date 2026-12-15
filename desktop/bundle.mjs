import {build} from 'esbuild';
import path from 'node:path';

// Shared React views in ../web must use the renderer's copy of React, even in a standalone desktop install.
await build({
  absWorkingDir: import.meta.dirname,
  entryPoints: ['ui/workspace.tsx'],
  outfile: 'renderer/workspace.js',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  target: 'chrome132',
  define: {'process.env.NODE_ENV': '"production"'},
  alias: {
    react: path.resolve(import.meta.dirname, 'node_modules/react'),
    'react-dom': path.resolve(import.meta.dirname, 'node_modules/react-dom'),
  },
  plugins: [
    {
      name: 'native-diff',
      setup(builder) {
        builder.onResolve({filter: /^\.\/diff-view$/}, () => ({
          path: path.resolve(import.meta.dirname, 'ui/patch.tsx'),
        }));
      },
    },
  ],
});
