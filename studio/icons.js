const paths = {
 bookmark:'M6 4q0-2 2-2h8q2 0 2 2v18l-6-4-6 4Z',
 wand:'m3 18 15-15 3 3-15 15-3-3Zm10-10 3 3M6 2v6M3 5h6m9 8v7m-3-3.5h6',
 menu:'M4 6h16M4 12h16M4 18h16',
 tune:'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h4m4 0h10M7 4h4v4H7zM13 10h4v4h-4zM7 16h4v4H7z',
 home:'M14 5l5 5M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16zM4 16l4 4',
 files:'M7 3h12a2 2 0 0 1 2 2v11M3 8a1 1 0 0 1 1-1h5l2 2h6a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
 book:'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
 list:'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
 tag:'M3 4a1 1 0 0 1 1-1h8l9 9a1.5 1.5 0 0 1 0 2l-7 7a1.5 1.5 0 0 1-2 0l-9-9zM7.5 7.5h.2v.2h-.2z',
 layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
 star:'m12 3 2.8 5.7 6.4.9-4.6 4.5 1.1 6.4-5.7-3-5.7 3 1.1-6.4-4.6-4.5 6.4-.9z',
 save:'M5 3h12l4 4v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM7 3v6h9V3M7 21v-8h10v8',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM9 9a3 3 0 1 1 4.4 2.6c-1 .6-1.4 1-1.4 2.4M12 17h.01',
 history:'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l3 2',
 dice:'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM7.5 7.5h.1m8.9 0h.1M12 12h.1m-4.6 4.5h.1m8.9 0h.1',
 shuffle:'M3 6h3c5 0 7 12 12 12h3M18 15l3 3-3 3M3 18h3c1 0 2-.6 3-2M15 8c1-1.5 2-2 3-2h3M18 3l3 3-3 3',
 check:'m5 12 4 4L19 6',close:'M6 6l12 12M6 18 18 6',plus:'M5 12h14M12 5v14',minus:'M5 12h14',
 down:'m6 9 6 6 6-6',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',
 undo:'M3 5v6h6M3 11c4-6 10-7 14-4s4 8 2 11a9 9 0 0 1-7 3',
 redo:'M21 5v6h-6M21 11c-4-6-10-7-14-4s-4 8-2 11a9 9 0 0 0 7 3',
 search:'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
 copy:'M9 8h10q2 0 2 2v9q0 2-2 2H9q-2 0-2-2v-9q0-2 2-2zM3 15V5q0-2 2-2h10',
 trash:'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
 eraser:'m4 16 10-12a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-9 10H8zM9 10l7 7M11 21h10',
 lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zM7 10V7a5 5 0 0 1 10 0v3M12 14v3',
 unlock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2zM7 10V7a5 5 0 0 1 10 0M12 14v3',
 spark:'M11 4C10 10 9 11 3 12c6 1 7 2 8 8 1-6 2-7 8-8-6-1-7-2-8-8ZM19 2v6m-3-3h6M4 17v4m-2-2h4',
 user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21v-2c0-6 16-6 16 0v2',
 ban:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM6 6l12 12',
 link:'M9 15l6-6M8 11l-2 2a4 4 0 0 0 6 6l2-2M10 7l2-2a4 4 0 0 1 6 6l-2 2',
 pin:'M16 3l5 5-4 2-3 7-7-7 7-3zM10 14l-7 7',
 keyboard:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M9 15h6',
 capsule:'M5 10l5-5a6.36 6.36 0 0 1 9 9l-5 5a6.36 6.36 0 0 1-9-9ZM8 7l9 9',
 eye:'M2 12Q12-3 22 12 12 27 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 shirt:'M8 3 2 6l2 6 3-1v10h10V11l3 1 2-6-6-3a4 4 0 0 1-8 0z',
 sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
 image:'M3 4h18v16H3zM3 17l5-5 3 3 5-6 5 6M8 8h.2',
 sort:'M6 3v18m-3-3 3 3 3-3M12 6h9m-9 5h6m-6 5h3',
 layout:'M3 4h18v16H3zM9 4v16',
 gear:'m10 2 4 0 .7 2.6 2 .9 2.5-1 2 3.5-2 2v3.8l2 2-2 3.5-2.5-1-2 .9L14 22h-4l-.7-2.8-2-.9-2.5 1-2-3.5 2-2V10l-2-2 2-3.5 2.5 1 2-.9ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0z'
}
export const icon = (name,size=18)=>`<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name==='dice'?2:1.8}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]||paths.tag}"/></svg>`
export function face(s) {
 let eyes='M8 10v1m8-1v1',mouth='M8.4 14q3.6 4 7.2 0',extra=''
 if(/cry|tear|sad|frown|worried/.test(s)){mouth='M9 17q3-4 6 0';extra='M6 13v2m12-2v2'}
 if(/smile|laugh|grin|happy|closed eyes/.test(s)) eyes='M6 11q2-3.8 4 0m4 0q2-3.8 4 0'
 if(/grin|laugh|open mouth|surprised|happy/.test(s)) mouth='M8.5 13.5h7q-3.5 8-7 0Z'
 if(/expressionless|serious|neutral|closed mouth/.test(s)) mouth='M10 16h4'
 if(/angry|annoyed|anger/.test(s)) {eyes='M6 8l4 2m4 0 4-2M8 10v1m8-1v1';mouth='M9 16q3-2 6 0'}
 if(/blush|embarrass|shy/.test(s))extra='M5 13h2m10 0h2'
 if(/wink|one eye/.test(s))eyes='M7 9v2m7-2 4 2-4 1'
 return `<svg class="ico" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9.5"/><path d="${eyes}${mouth}${extra}"/></svg>`
}
