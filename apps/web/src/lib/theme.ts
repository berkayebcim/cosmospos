export const THEME_STORAGE_KEY = 'orb.theme';

/** Applied before first paint by the inline script in the root layout (no theme flash). */
export const THEME_INIT_SCRIPT = `try{var t=localStorage.getItem('${THEME_STORAGE_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
