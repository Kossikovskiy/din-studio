import base from './vite.config.ts';
export default { ...base, build: {...base.build, outDir:'dist-probe', rollupOptions:{input:'browser-probe.html'}} };
