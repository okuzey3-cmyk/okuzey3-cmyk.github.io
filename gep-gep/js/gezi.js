/* =========================================================
   Gep Gep — Gezi bölümü
   Bulunduğun yerin rotası (Vikipedi), harita, gezi takibi,
   "biraz uzakta" yerler, kayıtlı rotalar, Galata örnek turu.
   ========================================================= */

const Gezi = (() => {
  /* ---------- Durum ---------- */
  let stops = GALATA, far = [], mode = 'galata', placeName = 'Galata', center = null;
  let pos = null, selected = GALATA[0].id, manual = false, storyOpen = false;
  let loadingNear = false, netErr = false, geoState = 'idle', watching = false;
  let map = null, mapReady = false, mapMarkers = [], needFit = true;

  let extras = [];   /* Yol üstündeki ekstra yerler: {…stop, seg} */
  const all = () => stops.concat(far, extras);
  const routeKey = () => mode==='galata' ? (placeName==='Galata' ? 'galata' : 'c-'+placeName) : `r-${center.lat.toFixed(3)},${center.lng.toFixed(3)}`;
  const visited = () => new Set(Store.get('done-'+routeKey(), []));
  const setVisited = s => Store.set('done-'+routeKey(), [...s]);
  const txt = s => s[lang] || s.tr || s.en;

  /* ---------- Vikipedi'den gezilecek yer bulma ---------- */
  const KEYS = {
    tr:['cami','camii','mescit','kale','kalesi','müze','müzesi',' han',' hanı','hamam','hamamı','köprü','köprüsü','türbe','türbesi',
        'mağara','mağarası','kilise','kilisesi','saray','sarayı','çeşme','çeşmesi','medrese','medresesi','külliye','külliyesi','bedesten',
        'kule','kulesi','anıt','anıtı','tekke','dergâh','dergahı','kervansaray','şelale','şelalesi','kanyon','kanyonu','gölü',
        'tabiat parkı','milli park','millî park','antik','tiyatro','tiyatrosu','ören','höyük','höyüğü','konak','konağı','köşk','köşkü','kasrı',
        'sinagog','surları','suru','kemeri','meydanı','çarşı','çarşısı','arasta','manastır','manastırı','şapel','tuz mağara','kaya mezar',
        'kalıntı','harabe','şehitliği','kanal','yalı','yalısı','sarnıç','sarnıcı','hisar','hisarı','kümbet','kümbeti','imaret',
        'heykel','heykeli',' garı','opera','operası','park ','parkı','iskele','iskelesi','bahçe','bahçesi','kütüphane','mezarlığı','fener','feneri','tersane','sanat merkezi','pazarı',
        'baraj','barajı','mesire','orman','ormanı','koru','korusu','plaj','plajı','göleti','tepe','tepesi','sahili','vadisi','şelalesi'],
    en:['mosque','castle','fortress','museum','bridge','tomb','mausoleum','cave','church','cathedral','palace','fountain','madrasa',
        'tower','monument','bath','hammam','caravanserai','waterfall','canyon','lake','national park','ancient','theatre','theater',
        'ruins','mansion','synagogue','square','bazaar','market','monastery','basilica','gate','walls','lighthouse','cistern','castle',
        'statue','opera house','park','garden','pier','library','cemetery','railway terminal','dam','reservoir','forest','beach','picnic','hill','valley']
  };
  // uzaktaki yerlerde öne çıksın diye ağırlık
  const STRONG = ['mağara','kanyon','şelale','milli park','millî park','tabiat parkı','antik','ören','kale','gölü','höyük','kaya mezar',
                  'cave','canyon','waterfall','national park','ancient','ruins','castle','fortress','lake'];
  const SKIP = ['mahallesi','köyü','ilçesi','lisesi','okulu','ilkokulu','ortaokulu','üniversitesi','fakültesi','istasyonu','durağı',
                'hastanesi','stadyumu','spor','kulübü','belediyesi','seçim','havalimanı','otoyol','caddesi','sokağı','apartmanı',
                'neighbourhood','district','school','university','station','hospital','stadium','club','airport','street',
                'tramvay','tramvayı','metro','metrosu','hattı','füniküler','teleferik','marmaray','metrobüs','otobüs','otogar','tram','line','railway','funicular','bus','ferry line'];
  const TRANSIT = /tramvay|tram\b|metro|\bgarı\b|\bgar\b|\btren\b|aktarma merkezi|\b[TM]\d{1,2}\b|metrobüs|marmaray|füniküler|funicular|teleferik|istasyon|station|durağı|durak\b|otobüs|otogar|hattı|\bline\b|railway/i;

  /* Olaylar yer değildir: saldırı, kaza, deprem, yangın, maç, seçim gibi maddeler ve yılla başlayan başlıklar asla gösterilmez */
  const EVENT = /saldırı|saldırısı|bombalama|bombalı|patlama|patlaması|terör|suikast|katliam|cinayet|kaza|kazası|deprem|yangın|yangını|sel felaketi|selleri|çöküşü|göçük|isyan|ayaklanma|olayları|olayı|protesto|darbe|savaş|muharebe|kuşatması|seçim|maçı|derbisi|turnuvası|şampiyonası|festivali|konseri|attack|bombing|explosion|massacre|murder|shooting|crash|earthquake|fire\b|riot|protest|election|match|tournament|championship|siege|battle|disaster|collapse|incident/i;
  const PLACEW = /müze|museum|anıtı?\b|memorial|şehitliği|camii|mescidi|kilisesi|church|sarayı|palace|kalesi|castle|parkı|park\b|meydanı|square|köprüsü|bridge|kulesi|tower/i;
  const isEvent = (title, more) => /^\s*\d{3,4}\b/.test(title) || (!PLACEW.test(title) && (EVENT.test(title) || (more ? EVENT.test(more) : false))) || (!PLACEW.test(title) && /\b(1[0-9]|20)\d{2}\b/.test(title));
  function isSight(title){
    if(isEvent(title)) return false;
    const t = ' '+title.toLocaleLowerCase(lang==='tr'?'tr':'en');
    if(TRANSIT.test(title)) return false;
    return !/ (mahallesi|köyü|ilçesi|beldesi|seçim bölgesi)$| \((mahalle|ilçe)\)$/i.test(t) && !/^(.*) (neighbourhood|district)$/i.test(t);
  }
  const weight = title => { const t = title.toLocaleLowerCase('tr'); return STRONG.some(w=>t.includes(w)) ? 1 : 0; };

  async function wiki(params){
    const u = `https://${lang}.wikipedia.org/w/api.php?format=json&formatversion=2&origin=*&` + new URLSearchParams(params);
    const r = await fetch(u); if(!r.ok) throw new Error(r.status); return r.json();
  }
  async function placeLabel(lat, lng){
    try{
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=12&lat=${lat}&lon=${lng}&accept-language=${lang}`);
      const a = (await r.json()).address || {};
      return a.town || a.city_district || a.city || a.county || a.province || a.state || '';
    }catch(e){ return ''; }
  }
  function cleanExtract(s){
    let m = String(s||'').replace(/\s*\([^()]*\)/g,'').replace(/\s*\([^()]*\)/g,'').replace(/\s+/g,' ').trim();
    const w = m.split(' '); if(w.length>140) m = w.slice(0,140).join(' ').replace(/[,;:]$/,'') + '…';
    return m;
  }
  function orderRoute(list, start){
    const rest=[...list], out=[]; let cur=start;
    while(rest.length){ rest.sort((a,b)=>dist(cur,a)-dist(cur,b)); cur=rest.shift(); out.push(cur); }
    /* 2-opt: en yakına git sırası bazen sonda uzun geri dönüşler yapar; çapraz kesişen yolları düzelt (ilk durak sabit kalır) */
    if(start && out.length > 3 && out.length <= 120){
      const P = [start, ...out]; let better = true, n = 0;
      while(better && n++ < 30){ better = false;
        for(let i=1;i<P.length-2;i++) for(let k=i+1;k<P.length-1;k++){
          const d0 = dist(P[i-1],P[i]) + dist(P[k],P[k+1]), d1 = dist(P[i-1],P[k]) + dist(P[i],P[k+1]);
          if(d1 + 1 < d0){ P.splice(i, k-i+1, ...P.slice(i,k+1).reverse()); better = true; } } }
      return P.slice(1);
    }
    return out;
  }
  function routeLength(){
    if(!stops.length) return 0; let m=0, cur=(center||pos||stops[0]);
    for(const x of stops){ m+=dist(cur,x); cur=x; } return m;
  }
  function mapsLink(){
    if(!stops.length) return '#';
    const v = visited(), left = stops.filter(x=>!v.has(x.id)); const list = left.length ? left : stops;
    const ll = x => `${x.lat.toFixed(6)},${x.lng.toFixed(6)}`;
    const start = pos || center, last = list[list.length-1], mids = list.slice(0,-1).slice(0,8);
    const walk = routeLength() < 6000;
    return 'https://www.google.com/maps/dir/?api=1' + (start?`&origin=${ll(start)}`:'') + `&destination=${ll(last)}`
         + (mids.length?`&waypoints=${encodeURIComponent(mids.map(ll).join('|'))}`:'') + `&travelmode=${walk?'walking':'driving'}`;
  }

  /* İstanbul: ilçe → semt. Dokununca o çevrenin yerleri açılır (Galata: elle yazılmış seçme rota) */
  const ILCE = [
    ['Fatih',41.0190,28.9500,[['Sultanahmet',41.0054,28.9768],['Eminönü',41.0170,28.9700],['Süleymaniye',41.0160,28.9640],['Fener',41.0292,28.9490],['Balat',41.0295,28.9486],['Edirnekapı',41.0310,28.9390],['Yedikule',41.0000,28.9230]]],
    ['Beyoğlu',41.0330,28.9780,[['Galata',41.0256,28.9741],['Karaköy',41.0225,28.9770],['Tünel',41.0310,28.9740],['Taksim',41.0370,28.9850],['Cihangir',41.0320,28.9830]]],
    ['Beşiktaş',41.0430,29.0070,[['Beşiktaş',41.0430,29.0070],['Yıldız',41.0480,29.0140],['Ortaköy',41.0476,29.0262],['Arnavutköy',41.0640,29.0430],['Bebek',41.0770,29.0430]]],
    ['Üsküdar',41.0255,29.0153,[['Üsküdar',41.0255,29.0153],['Kuzguncuk',41.0370,29.0300],['Beylerbeyi',41.0420,29.0420],['Çengelköy',41.0510,29.0510]]],
    ['Kadıköy',40.9906,29.0245,[['Kadıköy',40.9906,29.0245],['Moda',40.9810,29.0260],['Haydarpaşa',41.0010,29.0200],['Fenerbahçe',40.9680,29.0360]]],
    ['Bakırköy',40.9795,28.8723,[['Bakırköy',40.9795,28.8723],['Ataköy',40.9810,28.8480],['Yeşilköy',40.9600,28.8260],['Florya',40.9760,28.7880]]],
    ['Zeytinburnu',40.9930,28.9060,[['Zeytinburnu',40.9930,28.9060],['Topkapı',41.0120,28.9180],['Kazlıçeşme',40.9920,28.9140],['Merkezefendi',41.0040,28.9100]]],
    ['Eyüpsultan',41.0480,28.9340,[['Eyüp',41.0480,28.9340],['Pierre Loti',41.0560,28.9330],['Alibeyköy',41.0880,28.9380]]],
    ['Sarıyer',41.1668,29.0571,[['Sarıyer',41.1668,29.0571],['Emirgan',41.1070,29.0540],['İstinye',41.1130,29.0580],['Rumeli Hisarı',41.0850,29.0560]]],
    ['Beykoz',41.1340,29.0920,[['Kanlıca',41.0997,29.0656],['Anadolu Hisarı',41.0823,29.0675],['Beykoz',41.1340,29.0920]]],
    ['Adalar',40.8760,29.1290,[['Büyükada',40.8760,29.1290],['Heybeliada',40.8780,29.0980]]]
  ];
  let ilce = 'Beyoğlu', semtName = 'Galata';
  const ilceOf = n => ILCE.find(i=>i[0]===n || i[3].some(s=>s[0]===n));
  async function semtIntro(name, parent){
    const ck = 'semtinfo-'+lang+'-'+name, hit = Store.get(ck, null); if(hit) return hit;
    try{
      const j = await wiki({action:'query', generator:'search', gsrsearch:`${name} İstanbul`, gsrlimit:4, prop:'extracts', exintro:1, explaintext:1, exlimit:'max'});
      const key = String(name).toLocaleLowerCase('tr');
      const pg = (j.query?.pages||[]).sort((a,b)=>a.index-b.index).find(p=>String(p.title).toLocaleLowerCase('tr').includes(key) && /İstanbul|Istanbul/.test(p.extract||''));
      if(!pg) return null;
      const out = {title:name, text:cleanExtract(pg.extract), url:`https://${lang}.wikipedia.org/wiki/${encodeURIComponent(pg.title.replace(/ /g,'_'))}`};
      Store.set(ck, out); return out;
    }catch(e){ return null; }
  }
  const cutText = (t, n) => { t = String(t||'').replace(/\s+/g,' ').trim(); if(t.length <= n) return t; const c = t.slice(0, n), i = Math.max(c.lastIndexOf('. '), c.lastIndexOf('! '), c.lastIndexOf('? ')); return i > 200 ? c.slice(0, i+1) : c; };
  function addListen(box, name, text, foodTxt){
    const h = box.querySelector('h4'); if(!h || !text) return;
    const id = 'semt-'+name, full = cutText(text, 900) + (foodTxt ? ' ' + foodTxt : '');
    const b = document.createElement('button'); b.className = 'semtplay'; h.after(b);
    const paint = () => { const on = Voice.is(id); b.innerHTML = (on?ICON.pause:ICON.play) + `<span>${lang==='tr' ? (on?'Durdur':'Mahalle hikâyesini dinle') : (on?'Stop':'Listen to the area story')}</span>`; };
    b.onclick = () => { Voice.toggle(id, full, paint); paint(); };
    paint(); const iv = setInterval(()=>{ if(!b.isConnected){ clearInterval(iv); return; } paint(); }, 1000);
  }
  /* Semt yazısı 2 satırla açılır, uzunsa "Devamını oku" çıkar */
  function clampIntro(box){
    const p = box.querySelector(':scope > p'); if(!p) return;
    p.classList.add('clamp');
    requestAnimationFrame(()=>{
      if(p.scrollHeight <= p.clientHeight + 2){ p.classList.remove('clamp'); return; }
      const b = document.createElement('button'); b.className = 'more'; const tr = lang==='tr';
      b.textContent = tr ? 'Devamını oku' : 'Read more';
      b.onclick = () => { const open = p.classList.toggle('clamp'); b.textContent = open ? (tr?'Devamını oku':'Read more') : (tr?'Daha az göster':'Show less'); };
      p.after(b);
    });
  }
  async function showIntro(name){
    const box = $('semtInfo'); if(!box) return; const my = name; box.dataset.for = name;
    { const c0 = center || (stops[0] ? {lat:stops[0].lat, lng:stops[0].lng} : pos); if(c0){ loadEat(c0.lat, c0.lng, name); loadPicnic(c0.lat, c0.lng); } }
    const own = window.REHBER && REHBER.yazi[name];
    /* Ne yenir: semtin + bağlı olduğu ilçenin lezzetleri; konumla gelindiyse 3 km içindeki en yakın semt */
    const Ye = (window.REHBER && REHBER.yemek) || {};
    let fdName = name;
    const pick = n => { const own = Ye[n] || [], ic = ilceOf(n), par = ic && ic[0]!==n ? (Ye[ic[0]]||[]) : [];
      const seen = new Set(); return [...own, ...par].filter(x=>{ const k=x.tr[0]; if(seen.has(k)) return false; seen.add(k); return true; }); };
    let items = pick(name);
    if(!items.length && center){
      let best = null;
      ILCE.forEach(i=>[[i[0],i[1],i[2]], ...i[3]].forEach(s=>{ if(!Ye[s[0]]) return; const d = dist(center, {lat:s[1], lng:s[2]}); if(d < 3000 && (!best || d < best.d)) best = {d, n:s[0]}; }));
      if(best){ fdName = best.n; items = pick(best.n); }
    }
    const L = lang==='tr' ? 'tr' : 'en';
    const foodSay = items.length ? (L==='tr' ? 'Buraya gelmişken şunları dene: ' : 'While you are here, try: ') + items.slice(0,4).map(x=>x[L][0]).join(', ') + '.' : '';
    const food = items.length ? `<div class="food"><b>${fdName!==name ? (L==='tr'?`Yakınında ne yenir? · ${esc(fdName)}`:`What to eat nearby · ${esc(fdName)}`) : (L==='tr'?'Buraya gelmişken bunları ye':'What to eat here')}</b>
      <ul>${items.slice(0,8).map(x=>`<li><strong>${esc(x[L][0])}</strong><span>${esc(x[L][1])}</span></li>`).join('')}</ul></div>` : '';
    if(own){ box.hidden = false; box.innerHTML = `<h4>${esc(name)}</h4><p>${esc(own[lang]||own.tr)}</p>${food}<small>${lang==='tr'?'Gep Gep rehberi':'Gep Gep guide'}</small>`; addListen(box, name, own[lang]||own.tr, foodSay); clampIntro(box); return; }
    const r = await semtIntro(name); if(box.dataset.for !== my) return;
    if(!r || !r.text){ if(food){ box.hidden=false; box.innerHTML = `<h4>${esc(name)}</h4>${food}`; } else box.hidden = true; return; }
    box.hidden = false; box.innerHTML = `<h4>${esc(r.title)}</h4><p>${esc(r.text)}</p>${food}<small><a href="${esc(r.url)}" target="_blank" rel="noopener" style="color:inherit">${esc(T().src)}</a></small>`;
    addListen(box, name, r.text, foodSay); clampIntro(box);
  }
  function renderSemt(){
    const el = $('semt'), el2 = $('semt2'); if(!el) return;
    const cur = ilceOf(placeName); if(cur) ilce = cur[0];
    const fd = finding(); const sk = ilce+'|'+placeName+'|'+lang+'|'+fd; if(sk === renderSemt.last) return; renderSemt.last = sk; if(fd){ const bx=$('semtInfo'); if(bx){ bx.hidden=true; bx.dataset.for=''; } const be=$('eatNear'); if(be){ be.hidden=true; eatKey=''; } } else showIntro(placeName);
    const ic = ILCE.find(i=>i[0]===ilce) || ILCE[1];
    el.innerHTML = ILCE.map(([n])=>`<button data-ilce="${n}" class="${ic[0]===n&&!fd?'on':''}">${n}</button>`).join('');
    el2.innerHTML = ic[3].map(([n])=>`<button data-semt="${n}" class="${placeName===n&&!fd?'on':''}">${n}</button>`).join('');
    const go = (n, la, lo) => { picked = true; Voice.stop(); manual = false; storyOpen = false; semtName = n; loadNear(la, lo, n); showIntro(n); window.scrollTo({top:0, behavior:'smooth'}); };
    el.querySelectorAll('button').forEach(b=>b.onclick = () => { const x = ILCE.find(i=>i[0]===b.dataset.ilce); ilce = x[0]; go(x[0], x[1], x[2]); });
    el2.querySelectorAll('button').forEach(b=>b.onclick = () => { const x = ic[3].find(s=>s[0]===b.dataset.semt); go(x[0], x[1], x[2]); });
  }
  function useGalata(){ stops=GALATA; far=[]; mode='galata'; placeName='Galata'; center=null; selected=GALATA[0].id; needFit=true; orderedAt=null; reorderByPos(true); selected=stops[0].id; extras=[]; setTimeout(loadExtras, 50); }
  /* Elle yazılmış rehber (Fatih, Zeytinburnu...): mode 'galata' = seçme/elle yazılmış içerik */
  let picked = false;
  function useCurated(name){
    if(name==='Galata') return useGalata();
    const list = window.REHBER && REHBER.stopsFor(name); if(!list) return useGalata();
    stops = orderRoute(list.slice(), pos || list[0]); far=[]; mode='galata'; placeName=name; center=null;
    orderedAt = pos ? {lat:pos.lat, lng:pos.lng} : null; selected = stops[0].id; needFit = true; extras=[]; loadCuratedPics(); setTimeout(loadExtras, 50);
  }


  /* ---------- Harita verisi (Overpass) isteklerini sıraya koy: ücretsiz servis aynı anda 2 istek kabul ediyor.
     Biri reddederse yedek sunucuyu dene; hepsi başarısızsa hata fırlat ("yer yok" ile karıştırılmasın). ---------- */
  const OVP = ['https://overpass-api.de/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter'];
  let ovpChain = Promise.resolve(), ovpLastErr = '', ovpDown = false, proxyGeoDown = false;
  /* Kendi sunucumuz sıraya girmez (aynı anda birçok istek karşılar); sıra yalnızca doğrudan ücretsiz servislere gidince gerekir. */
  /* Ad seçimi: önce Türkçe/İngilizce ad; Latin harfli okunur bir ad yoksa (Arapça, Kiril...) adı at, yer listeye girmez */
  const READ = /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}\p{S}]+$/u;
  function fixNames(els){
    (els||[]).forEach(e=>{ const t = e.tags; if(!t) return;
      const best = [t['name:'+lang], t['name:tr'], t.name, t['name:en']].find(x=>x && READ.test(x));
      if(best) t.name = best; else delete t.name; });
    return els||[];
  }
  async function viaProxy(q){
    const ac = new AbortController(), tm = setTimeout(()=>ac.abort(), 19000);
    try{
      const r = await fetch(GEP.proxy.replace(/\/$/,'')+'/geo/overpass', {signal:ac.signal, method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({q})});
      clearTimeout(tm);
      if(r.ok){ const j = await r.json(); ovpDown = false; return fixNames(j.elements); }
      if(r.status===404||r.status===403||r.status===400) proxyGeoDown = true;
      let det = ''; try{ det = (await r.json()).detail || ''; }catch(e){}
      throw new Error(r.status + (det ? ' ' + det : ''));
    }catch(e){ clearTimeout(tm); throw e; }
  }
  function overpass(q, ms, tries){
    const direct = async (prev) => {
      let lastErr = prev;
      /* bütün yedek sunuculara aynı anda sor, ilk geçerli cevabı al */
      const one = async url => { const ac = new AbortController(), tm = setTimeout(()=>ac.abort(), ms||12000);
        try{ const r = await fetch(url, {signal:ac.signal, method:'POST', body:'data='+encodeURIComponent(q), headers:{'Content-Type':'application/x-www-form-urlencoded'}});
          if(!r.ok) throw new Error('ovp '+r.status); const j = await r.json();
          if(j.remark && /runtime error|timed out/i.test(j.remark)) throw new Error('ovp yoğun'); ovpDown = false; return fixNames(j.elements); }
        finally{ clearTimeout(tm); } };
      try{ return await Promise.any(OVP.map(one)); }catch(agg){ lastErr = (agg.errors||[])[0] || agg; }
      const sh = e => !e ? '-' : (e.name==='AbortError' ? 'zaman aşımı' : String(e.message||e).slice(0,140));
      ovpLastErr = (prev ? 'sunucu: ' + sh(prev) + ' · ' : '') + 'doğrudan: ' + sh(lastErr);
      throw new Error(ovpLastErr);
    };
    const queued = prev => { const p = ovpChain.then(()=>direct(prev), ()=>direct(prev)).catch(e=>{ ovpDown = true; throw e; }); ovpChain = p.catch(()=>{}); return p; };
    if(GEP.proxy && !proxyGeoDown) return viaProxy(q).catch(e => queued(e));
    return queued();
  }
  /* ---------- Yedek harita kaynağı: Nominatim (OpenStreetMap arama). Overpass cevap vermezse kullanılır.
     Kullanım kuralı: saniyede en fazla 1 istek — istekler arasında 1,1 sn beklenir. ---------- */
  let nomChain = Promise.resolve();
  function nomSearch(q, lat, lng, km){
    const run = async () => {
      await new Promise(r=>setTimeout(r, 1100));
      const dLat = km/111, dLng = km/(111*Math.cos(lat*Math.PI/180));
      const u = 'https://nominatim.openstreetmap.org/search?' + new URLSearchParams({q, format:'jsonv2', limit:'40', bounded:'1', extratags:'1',
        'accept-language':lang, viewbox:[lng-dLng, lat+dLat, lng+dLng, lat-dLat].map(x=>x.toFixed(5)).join(',')});
      const ac = new AbortController(), tm = setTimeout(()=>ac.abort(), 7000);
      try{ const r = await fetch(u, {signal:ac.signal}); clearTimeout(tm); return r.ok ? await r.json() : []; }catch(e){ clearTimeout(tm); return []; }
    };
    const p = nomChain.then(run, run); nomChain = p.catch(()=>{}); return p;
  }
  /* Nominatim sonucunu Overpass öğesi biçimine çevir (aynı işleme kodu kullanılsın) */
  const nomToEl = x => fixNames([{type:'n', id:x.osm_id, lat:+x.lat, lon:+x.lon,
    tags:Object.assign({}, x.extratags||{}, {name:x.name||'', [x.category]: x.type})}])[0];
  async function nomEls(queries, lat, lng, km){
    const seen = new Set(), out = [];
    for(const q of queries){ (await nomSearch(q, lat, lng, km)).forEach(x=>{ if(!x.name || seen.has(x.osm_type+x.osm_id)) return; seen.add(x.osm_type+x.osm_id); out.push(nomToEl(x)); }); }
    return out;
  }

  /* ---------- OpenStreetMap'ten yakın yerler (Vikipedi'de maddesi olmayan cami, anıt, iskele, park...) ---------- */
  const KIND = {
    cami:{tr:'Cami',en:'Mosque'}, ibadet:{tr:'İbadethane',en:'Place of worship'}, tarih:{tr:'Tarihî yapı',en:'Historic site'},
    muze:{tr:'Müze',en:'Museum'}, gezi:{tr:'Gezilecek yer',en:'Attraction'}, manzara:{tr:'Manzara noktası',en:'Viewpoint'},
    park:{tr:'Park',en:'Park'}, iskele:{tr:'İskele',en:'Pier'}, fener:{tr:'Fener',en:'Lighthouse'}, kule:{tr:'Kule',en:'Tower'},
    sanat:{tr:'Sanat eseri',en:'Artwork'}, anit:{tr:'Anıt',en:'Monument'},
    cesme:{tr:'Çeşme',en:'Fountain'}, kultur:{tr:'Kültür mekânı',en:'Cultural venue'}, carsi:{tr:'Çarşı',en:'Market'}, kopru:{tr:'Köprü',en:'Bridge'}, dogal:{tr:'Doğal güzellik',en:'Natural feature'}, liman:{tr:'Marina',en:'Marina'},
    mesire:{tr:'Mesire alanı',en:'Picnic area'}, baraj:{tr:'Baraj',en:'Dam'}, plaj:{tr:'Plaj',en:'Beach'}, doga:{tr:'Doğa alanı',en:'Nature area'}, gol:{tr:'Göl',en:'Lake'}, sahil:{tr:'Sahil yürüyüşü',en:'Seaside walk'}
  };
  const isSahil = t => /sahil|kordon|yürüyüş yolu|promenade|boardwalk|seafront/.test((t.name||'').toLocaleLowerCase('tr')) && (/^(footway|pedestrian|cycleway|path)$/.test(t.highway||'') || t.leisure==='promenade' || t.leisure==='park');
  function osmKind(t){
    if(t.tourism==='picnic_site'||t.leisure==='picnic_site') return 'mesire';
    if(t.waterway==='dam'||t.water==='reservoir') return 'baraj';
    if(t.natural==='beach') return 'plaj';
    if(t.leisure==='nature_reserve'||t.boundary==='protected_area'||t.landuse==='forest'||t.natural==='wood') return 'doga';
    if(t.natural==='water') return 'gol';
    if(t.amenity==='fountain') return 'cesme';
    if(t.amenity==='theatre'||t.amenity==='arts_centre'||t.amenity==='library') return 'kultur';
    if(t.amenity==='marketplace') return 'carsi';
    if(t.man_made==='bridge') return 'kopru';
    if(t.leisure==='marina') return 'liman';
    if(/^(peak|cave_entrance|spring|cliff)$/.test(t.natural||'')) return 'dogal';
    if(t.amenity==='place_of_worship') return (t.religion==='muslim'||t.building==='mosque') ? 'cami' : 'ibadet';
    if(t.tourism==='museum'||t.tourism==='gallery') return 'muze';
    if(t.tourism==='viewpoint') return 'manzara';
    if(t.tourism==='artwork') return 'sanat';
    if(t.tourism==='attraction'||t.tourism) return 'gezi';
    if(t.historic==='monument'||t.historic==='memorial') return 'anit';
    if(t.historic) return 'tarih';
    if(t.leisure==='park'||t.leisure==='garden') return 'park';
    if(t.man_made==='pier') return 'iskele';
    if(t.man_made==='lighthouse') return 'fener';
    if(t.man_made==='tower'||t.man_made==='water_tower') return 'kule';
    return '';
  }
  const snap = x => Math.round(x*250)/250;   /* ~450 m ızgara: yakın konumlar aynı sorguyu paylaşsın, sunucu önbelleği tutsun */
  /* Vikipedi'de ilçe/mahalle/köy maddeleri durak değildir (Bayrampaşa, Sultangazi gibi) */
  const AREA_DESC = /ilçesi|ilçe merkezi|mahallesi|\bmahalle\b|beldesi|köyü|\bsemti?\b|district of|neighbou?rhood|quarter of|municipality/i;
  async function osmPlaces(lat0, lng0){
    const lat = snap(lat0), lng = snap(lng0);
    try{
      const a = `(around:3000,${lat},${lng})`, b = `(around:6000,${lat},${lng})`;
      const q = `[out:json][timeout:12];(nwr${a}["name"]["amenity"~"^(place_of_worship|fountain|theatre|arts_centre|library|marketplace)$"];nwr${a}["name"]["historic"];`
        + `nwr${a}["name"]["tourism"]["tourism"!~"^(hotel|hostel|guest_house|apartment|motel|information|camp_pitch|chalet)$"];`
        + `nwr${a}["name"]["leisure"~"^(park|garden|picnic_site|nature_reserve|marina)$"];`
        + `nwr${a}["name"]["man_made"~"^(pier|lighthouse|tower|bridge|water_tower)$"];nwr${a}["name"]["natural"~"^(peak|cave_entrance|spring|cliff)$"];`
        + `nwr${b}["name"]["tourism"="picnic_site"];nwr${b}["name"]["leisure"~"^(picnic_site|nature_reserve)$"];nwr${b}["name"]["waterway"="dam"];`
        + `nwr${b}["name"~"[Ss]ahil|SAHİL|[Kk]ordon|KORDON|[Yy]ürüyüş [Yy]olu|[Pp]romenade|[Bb]oardwalk"]["highway"~"^(footway|pedestrian|cycleway|path)$"];nwr${b}["name"~"[Ss]ahil|SAHİL|[Kk]ordon|KORDON"]["leisure"~"^(park|promenade)$"];nwr${b}["name"]["leisure"="promenade"];nwr${b}["name"]["water"~"^(reservoir|lake)$"];nwr${b}["name"]["natural"="beach"];nwr${b}["name"]["landuse"="forest"]["name"~"Orman|Koru|Mesire|Tabiat",i];);out tags bb 400;`;
      let els;
      try{ els = await overpass(q, 4500, 1); }
      catch(err){ els = await nomEls(['tourist attraction','viewpoint','mosque','park','museum'], lat0, lng0, 3); }
      const seen = new Set();
      return els.map(e=>{
        const t = e.tags||{}, bb = e.bounds, la = e.lat ?? e.center?.lat ?? (bb && (bb.minlat+bb.maxlat)/2), lo = e.lon ?? e.center?.lon ?? (bb && (bb.minlon+bb.maxlon)/2), k = isSahil(t) ? 'sahil' : osmKind(t);
        const area = bb ? (bb.maxlat-bb.minlat)*111000*(bb.maxlon-bb.minlon)*84000 : 0;   /* m², kaba */
        if(!la || !lo || !k || !t.name) return null;
        if(isEvent(t.name) || t.railway || t.public_transport || (t.highway && k!=='sahil') || t.route || /^(tram|railway|vehicle|aircraft|locomotive|milestone|boundary_stone)$/.test(t.historic||'') || TRANSIT.test(t.name)) return null;
        if(/^(yes|no)$/i.test(t.name) || seen.has(t.name.toLowerCase())) return null; seen.add(t.name.toLowerCase());
        const strong = !!(/^(mesire|baraj|plaj|doga|gol|sahil)$/.test(k) || t.wikipedia || t.wikidata || (t.historic && k!=='anit') || k==='muze' || k==='gezi' || k==='manzara' || k==='iskele');
        /* Sıradan yerler (isimli her park, her mahalle camisi, su kulesi) ancak tarihî ya da kayıtlı ise girer */
        const notable = !!(t.wikipedia || t.wikidata || t.historic || t.heritage || t.start_date || t.architect || t.tourism || (k==='park' && (area >= 40000 || /millet bah|kent park|botanik|tema park|macera park|doğa park/i.test(t.name))));
        if((k==='park' || k==='kule' || k==='kultur' || k==='carsi') && !notable) return null;
        if((k==='cami' || k==='ibadet' || k==='cesme') && !notable && !/tarihi|tarihî|eski|historic/i.test(t.name)) return { _plain:true, id:'o'+e.type[0]+e.id, lat:la, lng:lo, title:t.name, kind:k, wp:'', strong:false, tags:t };
        return {id:'o'+e.type[0]+e.id, lat:la, lng:lo, title:t.name, kind:k, wp:t.wikipedia||'', strong, tags:t};
      }).filter(Boolean);
    }catch(e){ return []; }
  }

  /* ---------- Vikidata: madde gerçekten gezilebilir bir YER mi? Ne kadar tanınıyor? ----------
     Olay (saldırı, kaza, savaş, seçim...), insan, idari bölge, yerleşim, istasyon, cadde/yol, hat, şirket, spor kulübü dışarıda.
     Tanınırlık: kaç dilde Vikipedi maddesi olduğu (az dilde = az bilinen, gizli kalmış yer). */
  /* Kesin dışarıda: olay, insan, idari bölge, yerleşim, cadde, yol, hat, tekrarlı etkinlik, liste/anlam ayrımı sayfaları */
  const NOT_PLACE = ['Q12819564','Q55488','Q928830','Q2175765','Q1793804','Q1190554','Q5','Q56061','Q486972','Q79007','Q34442','Q728937','Q15275719','Q13406463','Q4167410','Q17442446'];
  /* Yumuşak: istasyon, spor kulübü — ama çok tanınıyorsa (Haydarpaşa, Sirkeci gibi) kalır */
  const SOFT_NOT = ['Q847017'];
  async function wdCheck(pageids){
    const out = {};
    try{
      const qids = {};
      for(let i=0;i<pageids.length;i+=50){
        const j = await wiki({action:'query', pageids:pageids.slice(i,i+50).join('|'), prop:'pageprops', ppprop:'wikibase_item'});
        (j.query?.pages||[]).forEach(p=>{ const q = p.pageprops?.wikibase_item; if(q) qids[q] = p.pageid; });
      }
      const list = Object.keys(qids); if(!list.length) return null;
      const ac = new AbortController(); setTimeout(()=>ac.abort(), 6000);
      const sparql = `SELECT ?i ?sl ?bad ?soft WHERE { VALUES ?i { ${list.map(q=>'wd:'+q).join(' ')} }
        OPTIONAL { ?i wikibase:sitelinks ?sl }
        OPTIONAL { ?i wdt:P197|wdt:P81|wdt:P1192 ?st . BIND(1 AS ?bad) }
        OPTIONAL { VALUES ?b { ${NOT_PLACE.map(q=>'wd:'+q).join(' ')} } ?i wdt:P31/wdt:P279* ?b . BIND(1 AS ?bad) }
        OPTIONAL { VALUES ?s { ${SOFT_NOT.map(q=>'wd:'+q).join(' ')} } ?i wdt:P31/wdt:P279* ?s . BIND(1 AS ?soft) } }`;
      const r = await fetch('https://query.wikidata.org/sparql?format=json&query='+encodeURIComponent(sparql), {signal:ac.signal, headers:{Accept:'application/sparql-results+json'}});
      if(!r.ok) return null;
      ((await r.json()).results?.bindings||[]).forEach(b=>{
        const q = b.i.value.split('/').pop(), id = qids[q]; if(!id) return;
        const o = out[id] || (out[id] = {sl:0, bad:false, soft:false});
        if(b.sl) o.sl = Math.max(o.sl, +b.sl.value);
        if(b.bad) o.bad = true;
        if(b.soft) o.soft = true;
      });
      Object.values(out).forEach(o=>{ if(o.soft && o.sl < 10) o.bad = true; });
      return out;
    }catch(e){ return null; }
  }

  /* ---------- Yakında ne yenir: harita verisinden yemek, çay, tatlı yerleri (zincirler hariç) ---------- */
  const EAT = [
    [/fish|seafood|balık/i, 'Balık', 'Fish'], [/kebab|kebap|grill|ocakbaşı|döner/i, 'Kebap', 'Kebab'],
    [/breakfast|kahvaltı/i, 'Kahvaltı', 'Breakfast'], [/pide|lahmacun/i, 'Pide & lahmacun', 'Pide'],
    [/börek|borek/i, 'Börek', 'Börek'], [/baklava|dessert|pastry|cake|muhallebi|tatlı/i, 'Tatlı', 'Dessert'],
    [/ice_cream|dondurma/i, 'Dondurma', 'Ice cream'], [/meze|meyhane/i, 'Meze', 'Meze'],
    [/köfte|kofte|meatball/i, 'Köfte', 'Köfte'], [/turkish|regional|ev yemeği|home|lokanta|esnaf/i, 'Türk mutfağı', 'Turkish'],
    [/tea|çay bahçesi|çay ocağı/i, 'Çay', 'Tea'], [/coffee|kahve/i, 'Kahve', 'Coffee']
  ];
  const CHAIN = /starbucks|mcdonald|burger king|kfc|popeyes|domino|pizza hut|little caesars|subway|simit sarayı|gloria jean|caribou|espresso lab|tavuk dünyası|usta dönerci|baydöner|komagene|sbarro|arby|carl'?s jr|dunkin|krispy|mado|kahve dünyası|coffy|bigchefs|midpoint|happy moon|köfteci yusuf|hd iskender|pasaport pizza/i;
  let eatKey = '';
  /* Yemek kartı kapalı başlar; dokununca açılır ve o zaman aranır (hem ekran sade, hem gereksiz istek yok) */
  async function loadEat(lat, lng, label){
    const box = $('eatNear'); if(!box) return;
    const key = lat.toFixed(3)+','+lng.toFixed(3)+lang; if(key===eatKey) return; eatKey = key;
    const tr = lang==='tr';
    box.hidden = false; box.classList.add('fold');
    box.innerHTML = `<button class="urgbtn" id="eatOpen"><b>${tr?'Yakında yemek ve kafe':'Food and cafés nearby'}</b><span>${tr?'Dokununca açılır':'Tap to open'}</span></button>`;
    $('eatOpen').onclick = () => { box.classList.remove('fold'); doEat(lat, lng, label, key); };
  }
  async function doEat(lat, lng, label, key){
    const box = $('eatNear'); if(!box) return;
    box.hidden = false; box.innerHTML = `<h4>${lang==='tr'?'Yakında yemek, çay, tatlı':'Food, tea and sweets nearby'}</h4><p class="muted">${lang==='tr'?'Aranıyor…':'Looking…'}</p>`;
    let list = [];
    const guard = setTimeout(()=>{ if(eatKey===key && box.querySelector('.muted') && /Aranıyor|Looking/.test(box.textContent)){
      box.innerHTML = `<h4>${lang==='tr'?'Yakında yemek, çay, tatlı':'Food, tea and sweets nearby'}</h4><p class="muted">${lang==='tr'?'Bu bölgede harita verisi geç geliyor.':'Map data is slow here.'}</p><button class="eatmore" id="eatRetry">${lang==='tr'?'Tekrar dene':'Try again'}</button>`; $('eatRetry').onclick = () => { eatKey = key; doEat(lat, lng, label, key); }; } }, 40000);
    try{
      const Q = R => { const a = `(around:${R},${snap(lat)},${snap(lng)})`; return `[out:json][timeout:12];(nwr${a}["name"]["amenity"~"^(restaurant|cafe|fast_food|ice_cream|food_court)$"];nwr${a}["name"]["shop"~"^(pastry|confectionery|bakery)$"];);out center tags 300;`; };
      let els;
      try{
        els = await overpass(Q(1200), 10000);
        if(els.length < 3) els = await overpass(Q(3000), 12000);   /* çevrede az kayıt varsa alanı büyüt */
      }catch(err){
        ovpLastErr = ovpLastErr || (err && err.message) || '';
        els = await nomEls(['restaurant','cafe'], lat, lng, 1.5);
        if(els.length < 3) els = els.concat(await nomEls(['restaurant','cafe'], lat, lng, 3.5));
        if(!els.length) throw err;
      }
      const seen = new Set(), ref = pos && dist(pos,{lat,lng}) < 3000 ? pos : {lat,lng};
      list = els.map(e=>{
        const t = e.tags||{}, la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon; if(!la||!lo||!t.name) return null;
        if(t.brand || t['brand:wikidata'] || CHAIN.test(t.name)) return null;
        const k = t.name.toLocaleLowerCase('tr'); if(seen.has(k)) return null; seen.add(k);
        const hay = [t.cuisine, t.name, t.amenity, t.shop].join(' ');
        let kind = EAT.find(x=>x[0].test(hay));
        if(!kind) kind = t.amenity==='cafe' ? [null,'Kafe','Café'] : t.shop ? [null,'Fırın & pastane','Bakery'] : t.amenity==='fast_food' ? [null,'Hızlı yemek','Quick bite'] : [null,'Lokanta','Restaurant'];
        const local = !!EAT.slice(0,10).find(x=>x[0].test(hay)) || /çay bahçesi|lokanta|esnaf|ocakbaşı|kahvaltı/i.test(t.name);
        return {name:t.name, kind: lang==='tr'?kind[1]:kind[2], lat:la, lng:lo, d:dist(ref,{lat:la,lng:lo}), local, quick: t.amenity==='fast_food', cafe: t.amenity==='cafe' || t.amenity==='ice_cream' || !!t.shop};
      }).filter(Boolean).sort((x,y)=> (y.local-x.local) || (x.quick-y.quick) || (x.d-y.d));
    }catch(e){ list = null; }
    clearTimeout(guard);
    if(eatKey !== key) return;
    if(list===null){ box.innerHTML = `<h4>${lang==='tr'?'Yakında yemek, çay, tatlı':'Food, tea and sweets nearby'}</h4><p class="muted">${lang==='tr'?'Harita servisi şu an cevap vermedi.':'The map service did not respond.'} <span class="err">(${esc(ovpLastErr||'?')})</span></p><button class="eatmore" id="eatRetry">${lang==='tr'?'Tekrar dene':'Try again'}</button>`; $('eatRetry').onclick = () => { eatKey = key; doEat(lat, lng, label, key); }; return; }
    if(!list.length){ box.innerHTML = `<h4>${lang==='tr'?'Yakında yemek, çay, tatlı':'Food, tea and sweets nearby'}</h4><p class="muted">${lang==='tr'?'3 km çevrede harita verisinde kayıtlı yemek yeri bulunamadı.':'No places recorded in the map data around here.'}</p>`; return; }
    const tr = lang==='tr', STEP = 10;
    const row = x => `<a class="eat" target="_blank" rel="noopener" href="${walkLink(x)}"><span class="t"><b>${esc(x.name)}</b><span>${esc(x.kind)}</span></span><span class="d">${fmt(x.d)}</span></a>`;
    const groups = [[tr?'Yemek':'Food', list.filter(x=>!x.cafe).slice(0,40)], [tr?'Kafe, tatlı ve fırın':'Cafés, sweets and bakeries', list.filter(x=>x.cafe).slice(0,40)]].filter(g=>g[1].length);
    box.innerHTML = `<h4>${tr?'Yakında yemek ve kafe':'Food and cafés nearby'}</h4>`
      + groups.map((g,i)=>`<div class="eg" data-i="${i}"><b class="egt">${g[0]}</b><div class="eats"></div><button class="eatmore" hidden></button></div>`).join('')
      + `<small>${tr?'Harita verisinden (© OpenStreetMap). Puan ya da temizlik bilgisi içermez; reklam ya da öneri değildir. Açık olup olmadığını gitmeden kontrol et.':'From map data (© OpenStreetMap). No ratings or hygiene info; not an ad or endorsement. Check opening hours before you go.'}</small>`;
    groups.forEach((g,i)=>{
      const el = box.querySelector(`.eg[data-i="${i}"]`), eb = el.querySelector('.eats'), mb = el.querySelector('.eatmore'); let shown = 4;
      const draw = () => { eb.innerHTML = g[1].slice(0, shown).map(row).join(''); const left = g[1].length - shown;
        mb.hidden = left <= 0; mb.textContent = tr ? `Daha fazla göster (${left})` : `Show more (${left})`; };
      mb.onclick = () => { shown += STEP; draw(); };
      draw();
    });
  }

  /* ---------- Piknik ve mesire: kapalı kart, dokununca aranır ---------- */
  let picnicKey = '';
  function loadPicnic(lat, lng){
    const box = $('picnic'); if(!box) return;
    const key = lat.toFixed(3)+','+lng.toFixed(3)+lang; if(key===picnicKey) return; picnicKey = key;
    const tr = lang==='tr';
    box.hidden = false; box.classList.add('fold');
    box.innerHTML = `<button class="urgbtn" id="picOpen"><b>${tr?'Yakında piknik, mesire ve millet bahçesi':'Picnic spots and parks nearby'}</b><span>${tr?'Dokununca açılır':'Tap to open'}</span></button>`;
    $('picOpen').onclick = () => { box.classList.remove('fold'); doPicnic(lat, lng, key); };
  }
  async function doPicnic(lat, lng, key){
    const box = $('picnic'), tr = lang==='tr', la = snap(lat), lo = snap(lng), head = `<h4>${tr?'Yakında piknik, mesire ve millet bahçesi':'Picnic spots and parks nearby'}</h4>`;
    box.innerHTML = head + `<p class="muted">${tr?'Aranıyor…':'Looking…'}</p>`;
    let els = null, picErr = '';
    try{
      const a = `(around:7000,${la},${lo})`;
      const q = `[out:json][timeout:15];(nwr${a}["name"]["tourism"="picnic_site"];nwr${a}["name"]["leisure"="picnic_site"];nwr${a}["name"~"Mesire|MESİRE|Piknik|PİKNİK|Millet Bah|MİLLET BAH|Millet bah"]["leisure"~"^(park|garden|nature_reserve)$"];nwr${a}["name"~"Mesire|MESİRE|Piknik"]["landuse"~"^(recreation_ground|forest)$"];);out center tags 200;`;
      els = await overpass(q, 12000);
    }catch(e){ picErr = (e && e.message) || '';
      try{ els = await nomEls(['millet bahçesi','mesire alanı','piknik alanı','picnic site'], lat, lng, 7); if(!els.length) els = null; }catch(e2){ els = null; } }
    if(picnicKey !== key) return;
    if(!els){ box.innerHTML = head + `<p class="muted">${tr?'Harita servisi şu an cevap vermedi.':'The map service did not respond.'}</p>${picErr?`<p class="muted err">${esc(picErr)}</p>`:''}<button class="eatmore" id="picRetry">${tr?'Tekrar dene':'Try again'}</button>`; $('picRetry').onclick = () => doPicnic(lat, lng, key); return; }
    const ref = pos && dist(pos,{lat,lng}) < 3000 ? pos : {lat,lng}, seen = new Set();
    const list = els.map(e=>{ const t = e.tags||{}, y = e.lat ?? e.center?.lat, x = e.lon ?? e.center?.lon; if(!y||!x||!t.name) return null;
      const k = t.name.toLocaleLowerCase('tr'); if(seen.has(k)) return null; seen.add(k);
      return {name:t.name, kind: /millet bah/i.test(t.name) ? (tr?'Millet bahçesi':'Nation\'s garden (park)') : t.tourism==='picnic_site'||t.leisure==='picnic_site' ? (tr?'Piknik alanı':'Picnic site') : (tr?'Mesire / park':'Recreation area'), lat:y, lng:x, d:dist(ref,{lat:y,lng:x})}; })
      .filter(Boolean).sort((p,q2)=>p.d-q2.d).slice(0,40);
    const row = x => `<a class="eat" target="_blank" rel="noopener" href="${walkLink(x)}"><span class="t"><b>${esc(x.name)}</b><span>${esc(x.kind)}</span></span><span class="d">${fmt(x.d)}</span></a>`;
    const note = `<small>${tr?'Harita verisinden (© OpenStreetMap). Mangal ve ateş yakmak birçok mesirede yasaktır; girişteki levhaya bak. Açık olup olmadığını gitmeden kontrol et.':'From map data (© OpenStreetMap). Barbecues and open fires are banned in many recreation areas; check the sign at the entrance. Check opening hours before you go.'}</small>`;
    if(!list.length){ box.innerHTML = head + `<p class="muted">${tr?'7 km çevrede harita verisinde kayıtlı piknik alanı bulunamadı.':'No picnic areas recorded within 7 km.'}</p>` + note; return; }
    box.innerHTML = head + `<div class="eats"></div><button class="eatmore" hidden></button>` + note;
    const eb = box.querySelector('.eats'), mb = box.querySelector('.eatmore'); let shown = 5;
    const draw = () => { eb.innerHTML = list.slice(0, shown).map(row).join(''); const left = list.length - shown;
      mb.hidden = left <= 0; mb.textContent = tr ? `Daha fazla göster (${left})` : `Show more (${left})`; };
    mb.onclick = () => { shown += 10; draw(); }; draw();
  }

  /* ---------- Rota konuma göre: en yakın duraktan başla ---------- */
  let orderedAt = null;
  function reorderByPos(force){
    if(!pos || stops.length < 2) return false;
    if(!force && orderedAt && dist(pos, orderedAt) < 400) return false;
    if(Voice.id) return false;
    orderedAt = {lat:pos.lat, lng:pos.lng};
    const v = visited(), done = stops.filter(s=>v.has(s.id)), left = stops.filter(s=>!v.has(s.id));
    let next;
    if(placeName==='Galata'){   /* Galata yürüyüş sırası korunur, sadece yakın uçtan başlanır */
      next = dist(pos, left[0]||stops[0]) <= dist(pos, left[left.length-1]||stops[stops.length-1]) ? stops : stops.slice().reverse();
    } else next = [...orderRoute(left, pos), ...done];
    const changed = next.map(s=>s.id).join() !== stops.map(s=>s.id).join();
    stops = next; if(changed){ assignExtras(); mapKey = ''; }
    return changed;
  }

  /* ---------- Yol üstündeki ekstra yerler: iki durak arasına 250 m'den yakın manzara, ünlü yer, sanat eseri ---------- */
  let extraPool = [], extraBox = '';
  function segDist(p, a, b){
    const k = Math.cos(p.lat*Math.PI/180)*111320, m = 110540;
    const ax=(a.lng-p.lng)*k, ay=(a.lat-p.lat)*m, bx=(b.lng-p.lng)*k, by=(b.lat-p.lat)*m;
    const dx=bx-ax, dy=by-ay, L=dx*dx+dy*dy; let t = L ? -(ax*dx+ay*dy)/L : 0; t=Math.max(0,Math.min(1,t));
    return Math.hypot(ax+t*dx, ay+t*dy);
  }
  function assignExtras(){
    extras = [];
    if(stops.length < 2 || !extraPool.length) return;
    const per = {};
    extraPool.forEach(o=>{
      if(stops.some(s=>dist(s,o) < 70 || s.title===o.title || txt(s).ad===o.title)) return;
      let best = -1, bd = 1e9;
      for(let i=0;i<stops.length-1;i++){ const d = segDist(o, stops[i], stops[i+1]); if(d < bd){ bd=d; best=i; } }
      if(best<0 || bd > 250) return;
      (per[best] = per[best] || []).push({...o, seg:best, off:bd});
    });
    Object.values(per).forEach(a=>{ a.sort((x,y)=>(y.score-x.score)||(x.off-y.off)); extras.push(...a.slice(0,2)); });
    extras = extras.slice(0, 14);
  }
  async function loadExtras(){
    if(stops.length < 2) { extras=[]; return; }
    const lats = stops.map(s=>s.lat), lngs = stops.map(s=>s.lng);
    const pad = 0.003, bb = [Math.min(...lats)-pad, Math.min(...lngs)-pad, Math.max(...lats)+pad, Math.max(...lngs)+pad];
    if((bb[2]-bb[0])*(bb[3]-bb[1]) > 0.02) { extras=[]; return; }   /* çok geniş alanlarda (ilçe geneli) arama yapma */
    const key = bb.map(x=>x.toFixed(3)).join(','); if(key===extraBox){ assignExtras(); return; } extraBox = key;
    try{
      const B = `(${bb.join(',')})`;
      const q = `[out:json][timeout:10];(nwr${B}["name"]["tourism"~"^(viewpoint|attraction|artwork|museum)$"];nwr${B}["name"]["historic"]["wikidata"];`
        + `nwr${B}["name"]["amenity"~"^(cafe|restaurant)$"]["wikidata"];nwr${B}["name"]["leisure"~"^(park|garden)$"]["wikidata"];nwr${B}["name"]["man_made"~"^(lighthouse|tower)$"]["historic"];);out center tags 200;`;
      const els = await overpass(q, 9000);
      const seen = new Set();
      extraPool = els.map(e=>{
        const t = e.tags||{}, la = e.lat ?? e.center?.lat, lo = e.lon ?? e.center?.lon; if(!la||!lo||!t.name || seen.has(t.name)) return null; seen.add(t.name);
        if(isEvent(t.name) || TRANSIT.test(t.name)) return null;
        const kind = t.tourism==='viewpoint' ? (lang==='tr'?'Manzara noktası':'Viewpoint') : t.tourism==='artwork' ? (lang==='tr'?'Sanat eseri':'Artwork')
          : t.tourism==='museum' ? (lang==='tr'?'Müze':'Museum') : (t.amenity ? (lang==='tr'?'Ünlü mekân':'Famous spot') : (lang==='tr'?'Görülecek yer':'Sight'));
        const score = (t.tourism==='viewpoint'?3:0) + (t.wikidata?2:0) + (t.tourism==='attraction'?1:0);
        const desc = t['description:'+lang] || t.description || '';
        return {id:'x'+e.type[0]+e.id, lat:la, lng:lo, title:t.name, extra:true, score, img:'',
          [lang]:{ad:t.name, kisa:kind, metin: desc || (lang==='tr'?`${t.name}, rotanın iki durağı arasında, yolunun üstünde kalan bir ${kind.toLocaleLowerCase('tr')}. Geçerken uğramaya değer.`:`${t.name} is a ${kind.toLowerCase()} right on your way between two stops. Worth a quick stop as you pass.`), rehber:true}};
      }).filter(Boolean);
    }catch(e){ extraPool = []; extraBox = ''; }
    assignExtras(); mapKey=''; App.refresh();
  }

  /* ---------- Hava durumuna göre: yağmur/soğuk/sıcakta kapalı, güzel havada açık hava yerleri işaretlenir ---------- */
  const INDOOR = /müze|museum|cami|mosque|mescit|kilise|church|sinagog|synagogue|sarnıç|cistern|çarşı|bazaar|saray|palace|\bhan\b|hanı|hamam|türbe|tomb|galeri|gallery|kütüphane|library|patrikhane|lise|sanat merkezi|tiyatro|theatre/i;
  const OUTDOOR = /park|bahçe|garden|manzara|viewpoint|sahil|plaj|beach|koru|orman|mesire|baraj|dam|sur\b|surlar|walls|bostan|meydan|square|iskele|pier|tepe|hill|hisar|kemer|aqueduct|evleri|merdiven/i;
  let wx = null, wxKey = '';
  const placeType = s => { const t = txt(s), h = (t.ad||'')+' '+(t.kisa||''); return INDOOR.test(h) ? 'in' : OUTDOOR.test(h) ? 'out' : ''; };
  async function loadWx(lat, lng){
    const key = lat.toFixed(1)+','+lng.toFixed(1); if(key===wxKey && wx) return; wxKey = key;
    try{
      const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,weather_code,precipitation,wind_speed_10m&timezone=auto`);
      const c = (await r.json()).current; if(!c) return;
      const code = c.weather_code, t = Math.round(c.temperature_2m), wet = c.precipitation > 0.1 || (code>=51 && code<=67) || (code>=80 && code<=99), snow = (code>=71 && code<=77) || code===85 || code===86;
      const mood = (wet||snow) ? 'in' : (t <= 4 ? 'in' : t >= 32 ? 'in' : (code<=3 && c.wind_speed_10m < 35 ? 'out' : ''));
      const icon = snow ? '❄️' : wet ? '🌧' : code>=45 && code<=48 ? '🌫' : code<=1 ? '☀️' : code<=3 ? '⛅' : '☁️';
      const tr = snow ? 'Kar yağıyor' : wet ? 'Yağmurlu' : code>=45&&code<=48 ? 'Sisli' : code<=1 ? 'Güneşli' : code<=3 ? 'Parçalı bulutlu' : 'Bulutlu';
      const en = snow ? 'Snowing' : wet ? 'Rainy' : code>=45&&code<=48 ? 'Foggy' : code<=1 ? 'Sunny' : code<=3 ? 'Partly cloudy' : 'Cloudy';
      wx = {t, icon, tr, en, mood, hot: t >= 32, cold: t <= 4, wet, snow, idea: snow ? 'snow' : wet ? 'wet' : t <= 8 ? 'cold' : t >= 30 ? 'hot' : 'nice'};
      App.refresh();
    }catch(e){}
  }
  function renderWx(u){
    const el = $('wx'); if(!el) return;
    if(!wx || finding()){ el.hidden = true; return; }
    const L = lang==='tr', n = wx.mood ? stops.filter(s=>placeType(s)===wx.mood).length : 0;
    let tip;
    if(wx.mood==='in') tip = L ? (wx.hot ? `Hava çok sıcak; ${n} kapalı ve serin yer ☂ ile işaretli.` : `${wx.snow?'Kar yağıyor':wx.wet?'Yağmur var':'Hava soğuk'}; rotadaki ${n} kapalı yer ☂ ile işaretli.`)
                               : `${wx.hot?'Very hot':wx.cold?'Cold':'Wet'} weather; ${n} indoor places are marked ☂.`;
    else if(wx.mood==='out') tip = L ? `Hava güzel; ${n} açık hava yeri ☀ ile işaretli, manzaranın tadını çıkar.` : `Nice weather; ${n} open-air places are marked ☀.`;
    else tip = L ? 'Hava her yer için uygun.' : 'Weather suits any place.';
    const ideas = (WXIDEA[wx.idea]||WXIDEA.nice)[L?'tr':'en'];
    el.hidden = false; el.innerHTML = `<span class="ic">${wx.icon}</span><b>${wx.t}°</b><span>${esc(L?wx.tr:wx.en)}</span><em>${esc(tip)}</em>
      <details class="wxi"><summary>${L?'Bu havada ne yapılır?':'What to do in this weather?'}</summary><ul>${ideas.map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details>`;
  }
  /* Bu havada ne yapılır: genel öneriler (mekân adı yok) */
  const WXIDEA = {
    snow: {tr:['Korularda kar yürüyüşü: Emirgan, Yıldız ya da Beykoz Korusu','Pierre Loti ya da Çamlıca tepesinde karlı manzara ve sıcak çay','Deniz kenarında camlı bir kafede salep','Kayak için en yakın merkezler: Kartepe (Kocaeli) ve Uludağ (Bursa); yol durumunu gitmeden kontrol et'],
           en:['Snow walk in a grove: Emirgan, Yıldız or Beykoz','Snowy view and hot tea on Pierre Loti or Çamlıca hill','Salep in a glassed-in café by the sea','Nearest ski resorts: Kartepe (Kocaeli) and Uludağ (Bursa); check road conditions first']},
    wet:  {tr:['Müzeler ve sarnıçlar: Yerebatan, Binbirdirek, Topkapı','Kapalıçarşı ve Mısır Çarşısı gibi kapalı çarşılar','Tarihî bir hamam','Vapurun kapalı salonundan yağmurlu Boğaz'],
           en:['Museums and cisterns: Basilica Cistern, Binbirdirek, Topkapı','Covered markets like the Grand Bazaar and Spice Bazaar','A historic hamam','The rainy Bosphorus from a ferry\'s indoor deck']},
    cold: {tr:['Deniz kenarında camlı bir kafede çay ya da salep','Vefa\'da boza, üstüne leblebi ve tarçın','Tarihî bir hamamda ısınmak','Kestane kebap eşliğinde kısa bir sahil yürüyüşü'],
           en:['Tea or salep in a glassed-in café by the sea','Boza in Vefa with chickpeas and cinnamon','Warm up in a historic hamam','A short shore walk with roasted chestnuts']},
    hot:  {tr:['Gezilere sabah erken ya da akşamüstü çık','Serin sarnıçlar ve kalın duvarlı camiler','Adalar\'a ya da Boğaz\'a vapur','Kilyos gibi Karadeniz plajları; dalga ve akıntı uyarılarına dikkat'],
           en:['Go out early morning or late afternoon','Cool cisterns and thick-walled mosques','A ferry to the Islands or up the Bosphorus','Black Sea beaches like Kilyos; mind wave and current warnings']},
    nice: {tr:['Boğaz kıyısında yürüyüş: Bebek, Arnavutköy, Kuzguncuk','Moda sahilinde gün batımı','Emirgan Korusu\'nda piknik','Vapurla Kadıköy–Eminönü arası, martılara simit'],
           en:['A Bosphorus shore walk: Bebek, Arnavutköy, Kuzguncuk','Sunset on the Moda shore','A picnic in Emirgan Grove','Ferry between Kadıköy and Eminönü, simit for the gulls']}
  };
  const wxBadge = s => (wx && wx.mood && placeType(s)===wx.mood) ? `<i class="wxb">${wx.mood==='in'?'☂':'☀'}</i>` : '';

  async function loadNear(lat, lng, label){
    if(!GEP.nearWeb){ useGalata(); manual=false; return App.refresh(); }   /* Vikipedi'den yakın yer çekme kapalı (ticari temizlik) */
    if(label==='Galata' || (!label && dist({lat,lng}, GALATA[0]) < 1500)){ useGalata(); manual=false; return App.refresh(); }
    if(label && window.REHBER && REHBER.stopsFor(label)){ useCurated(label); manual=false; storyOpen=false; return App.refresh(); }
    loadingNear=true; netErr=false; Voice.stop(); App.refresh();
    try{
      let osmLate = false; const osmFull = osmPlaces(lat, lng);
      const osmP = Promise.race([osmFull, new Promise(r=>setTimeout(()=>{ osmLate = true; r([]); }, 5000))]);
      const g = await wiki({action:'query', list:'geosearch', gscoord:`${lat}|${lng}`, gsradius:10000, gslimit:200});
      let c = (g.query?.geosearch||[]).filter(x=>isSight(x.title)).sort((a,b)=>a.dist-b.dist).slice(0,120);
      const wd = await wdCheck(c.map(x=>x.pageid));
      if(wd){ c = c.filter(x=>!(wd[x.pageid]||{}).bad); c.forEach(x=>{ x.sl = (wd[x.pageid]||{}).sl||0; }); }
      let near = c.filter(x=>x.dist<=3000);
      if(near.length < 4) near = c.filter(x=>x.dist<=6000);
      if(near.length < 3) near = c;
      near = near.slice(0, 40);
      const nearIds = new Set(near.map(x=>x.pageid));
      let farC = c.filter(x=>!nearIds.has(x.pageid)).sort((a,b)=>(weight(b.title)-weight(a.title)) || (a.dist-b.dist)).slice(0,4);
      const osmAll = await osmP;
      if(!near.length && !osmAll.length){ useGalata(); loadingNear=false; toast(T().none, 3200); return App.refresh(); }
      const ids = near.concat(farC).map(x=>x.pageid);
      /* Vikipedi tek seferde en fazla 20 özet verir: 20'şerli gruplar hâlinde iste */
      const groups = []; for(let i=0;i<ids.length;i+=20) groups.push(ids.slice(i,i+20));
      const parts = await Promise.all(groups.map(gr => wiki({action:'query', pageids:gr.join('|'), prop:'extracts|description|pageimages',
                           exintro:1, explaintext:1, exlimit:'max', piprop:'thumbnail|name', pithumbsize:640}).catch(()=>({}))));
      const pages = [].concat(...parts.map(d=>d.query?.pages||[]));
      /* Fotoğraf yalnızca Commons'ta ve uygun lisanslıysa gösterilir; yazar/lisans etiketi eklenir */
      const infos = {}, nmz = n => String(n||'').replace(/^File:/,'').replace(/_/g,' ');
      const names = [...new Set(pages.map(p=>p.pageimage).filter(Boolean))];
      if(names.length){ try{
        const rr = await fetch('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({action:'query', format:'json', formatversion:'2', origin:'*',
          titles:names.map(n=>'File:'+nmz(n)).join('|'), prop:'imageinfo', iiprop:'url|extmetadata'}));
        ((await rr.json()).query?.pages||[]).forEach(p=>{
          const ii=(p.imageinfo||[])[0]; if(!ii) return; const m=ii.extmetadata||{}, lic=(m.LicenseShortName||{}).value||'';
          if((m.NonFree||{}).value==='true' || /NC|ND/i.test(lic.replace(/CC BY-SA/i,'')) || !LIC_OK.test(lic)) return;
          infos[nmz(p.title)] = {page:ii.descriptionurl, lic, by:plain((m.Artist||{}).value).slice(0,40)||'Wikimedia Commons'};
        });
      }catch(e){} }
      const make = (x, isFar) => {
        const pg = pages.find(p=>p.pageid===x.pageid)||{};
        const t = {ad:x.title, kisa:pg.description||'', metin:cleanExtract(pg.extract)||x.title};
        const inf = pg.thumbnail && infos[nmz(pg.pageimage)];
        return {id:'w'+x.pageid, lat:x.lat, lng:x.lon, img:inf?pg.thumbnail.source:'', pic:inf?{src:pg.thumbnail.source, ...inf}:undefined, wiki:true, far:isFar, title:x.title,
          gizli: wd ? (x.sl||0) <= 3 : false, unlu: (x.sl||0) >= 15, [lang]:t};
      };
      center = {lat, lng};
      const wikiStops = near.map(x=>make(x,false)).filter(s=>{ const t = s[lang]||{};
        const fs0 = String(t.metin||'').split(/[.!?]/)[0];
        return !TRANSIT.test(t.kisa||'') && !/metro|tramvay|metrobüs|marmaray|istasyon|durağı|\b[TM]\d{1,2}\b/i.test(fs0) && !AREA_DESC.test(t.kisa||'') && !isEvent(t.ad||'', (t.kisa||'')+' '+String(t.metin||'').split(/[.!?]/)[0]); });
      /* OpenStreetMap yerleri: Vikipedi'dekilerle çakışanları ele, sıradan camilerden en fazla 3 al */
      const nm = x => x.toLocaleLowerCase('tr').replace(/[^a-zçğıöşü0-9]/g,'');
      const buildOsm = async (osmAll, wikiStops) => {
      const fresh = osmAll.filter(o=>!wikiStops.some(w=>dist(o,w)<25 || nm(w.title).includes(nm(o.title)) || nm(o.title).includes(nm(w.title))))
        .map(o=>({...o, d:dist(o,{lat,lng})})).filter(o=>o.d<=(/^(mesire|baraj|plaj|doga|gol|sahil)$/.test(o.kind)?6000:3000)).sort((a,b)=>a.d-b.d);
      const pick = [...fresh.filter(o=>!o._plain), ...fresh.filter(o=>o._plain).slice(0,3)].sort((a,b)=>a.d-b.d).slice(0, 50);
      const wpTitle = {};   /* OSM'de wikipedia etiketi olanların metnini Vikipedi'den al */
      await Promise.all(pick.filter(o=>/^(tr|en):/.test(o.wp)).map(async o=>{ try{
        const [pre, ...rest] = o.wp.split(':'), j = await (await fetch(`https://${pre}.wikipedia.org/w/api.php?` + new URLSearchParams({action:'query', format:'json', formatversion:'2', origin:'*',
          titles:rest.join(':'), prop:'extracts', exintro:1, explaintext:1}))).json();
        const ex = cleanExtract(j.query?.pages?.[0]?.extract); if(ex) wpTitle[o.id] = ex; }catch(e){} }));
      const osmStops = pick.map(o=>{
        const k = KIND[o.kind], ex = wpTitle[o.id];
        const where = label || (lang==='tr'?'bu çevrede':'in this area');
        const tg = o.tags||{}, yr = String(tg.start_date||'').match(/\d{3,4}/), yil = yr ? yr[0] : '';
        const by = tg.architect || '', den = tg.denomination || '';
        const trBits = [yil ? `${yil} yılında yapılmıştır.` : '', by ? `Mimarı ${by}.` : '', tg.heritage ? 'Koruma altındaki tarihî yapılardandır.' : '',
                        tg.description || tg['description:tr'] || ''].filter(Boolean).join(' ');
        const enBits = [yil ? `Built in ${yil}.` : '', by ? `Architect: ${by}.` : '', tg.heritage ? 'It is a protected heritage site.' : '',
                        tg['description:en'] || ''].filter(Boolean).join(' ');
        const tr = ex || (o.kind==='sahil' ? `${o.title}, ${where} deniz kıyısında yürüyüş için kullanılan bir yol. Kıyı boyunca yürüyüp denizi izleyebilir, çay ya da kahve molası verebilirsin; gün batımında en güzel hâlini alır.` : `${o.title}, ${where} bulunan bir ${k.tr.toLocaleLowerCase('tr')}. ${trBits || 'Kalabalık rehberlerde pek yer almayan, çevrenin kendi köşelerinden biridir; yerindeki bilgi levhası hikâyesini anlatır.'}`);
        const en = ex || (o.kind==='sahil' ? `${o.title} is a seaside path ${label?'in '+label:'in this area'}. Walk along the shore, watch the sea and stop for tea or coffee; it looks its best at sunset.` : `${o.title} is a ${k.en.toLowerCase()} ${label?'in '+label:'in this area'}. ${enBits || 'It rarely appears in the big guidebooks, one of the area\'s own corners; the sign on site tells its story.'}`);
        const kisaTr = yil ? `${k.tr} · ${yil}` : k.tr, kisaEn = yil ? `${k.en} · ${yil}` : k.en;
        return {id:o.id, lat:o.lat, lng:o.lng, img:'', osm:true, far:false, title:o.title, gizli:!o.wp, wp:o.wp||'', tags:(o.tags&&o.tags.wikidata)?{wikidata:o.tags.wikidata}:undefined,
          [lang]:{ad:o.title, kisa: lang==='tr'?kisaTr:kisaEn, metin: lang==='tr'?tr:en, rehber:!ex}};
      });
        return osmStops;
      };
      const osmStops = await buildOsm(osmAll, wikiStops);
      stops = orderRoute([...wikiStops, ...osmStops].slice(0,80), pos || center);
      far = farC.map(x=>make(x,true)).filter(s=>!AREA_DESC.test((s[lang]||{}).kisa||''));
      orderedAt = pos ? {lat:pos.lat, lng:pos.lng} : null; extras=[]; setTimeout(loadExtras, 50);
      mode = 'near'; manual = false; storyOpen = false; needFit = true;
      selected = autoPick();
      /* Harita verisi geç geldiyse (yedek kaynak dahil) sonradan listeye ekle */
      if(osmLate){ const myC = center; osmFull.then(async late => {
        if(center !== myC || mode !== 'near' || !late.length) return;
        const add = await buildOsm(late, stops.filter(s=>s.wiki));
        const have = new Set(stops.map(s=>s.id)), fresh2 = add.filter(s=>!have.has(s.id)); if(!fresh2.length || center !== myC) return;
        const v = visited(); stops = orderRoute([...stops.filter(s=>!v.has(s.id)), ...fresh2].slice(0,80), pos || center).concat(stops.filter(s=>v.has(s.id)));
        assignExtras(); mapKey = ''; App.refresh();
      }).catch(()=>{}); }
      placeName = label || await placeLabel(lat, lng) || (lang==='tr'?'Yakınındakiler':'Nearby');
    }catch(e){
      netErr = true;
      // internet yoksa yakındaki kayıtlı rotayı aç
      const r = Journal.routes().find(r=>dist(r.center,{lat,lng}) < 15000 && r.lang===lang);
      if(r){ openSaved(r, true); toast(T().offlineRoute, 3000); }
    }
    loadingNear=false; App.refresh();
  }

  function openSaved(r, silent){
    stops = r.stops; far = r.far||[]; center = r.center; placeName = r.place; mode = r.mode||'near';
    if(mode==='galata'){ useCurated(r.place||'Galata'); }
    manual = false; storyOpen = false; needFit = true; netErr = false; selected = autoPick();
    if(!silent){ App.show('gezi'); App.refresh(); }
  }

  /* ---------- Rehber anlatımı (Gemini; anahtar varsa) ---------- */
  const guideBusy = new Set();
  function ensureGuide(s){
    const t = s[lang]; if(!t || t.rehber || guideBusy.has(s.id) || !hasAI()) return;
    const ck = 'g-'+lang+'-'+s.id, cached = Store.get(ck, null);
    if(cached){ t.metin = cached; t.rehber = true; return; }
    guideBusy.add(s.id);
    const dil = lang==='tr' ? 'Türkçe' : 'English';
    const prompt = `Aşağıdaki ansiklopedi bilgisini, yerinde duran bir gezgine anlatan samimi bir tur rehberi gibi ${dil} olarak yeniden yaz. 90-120 kelime. SADECE verilen bilgileri kullan; yeni tarih, sayı ya da olay uydurma. Başlık, liste, emoji yok; düz metin döndür.\n\nYer: ${s.title}\nBilgi: ${t.metin}`;
    AI.ask([{text:prompt}], {temperature:.5})
      .then(out=>{ if(out.length>80){ t.metin=out; t.rehber=true; Store.set(ck,out); if(!Voice.id) App.refresh(); } })
      .catch(()=>{}).finally(()=>guideBusy.delete(s.id));
  }

  /* ---------- Hangi durak öne çıksın ---------- */
  function autoPick(){
    const v = visited(), left = stops.filter(x=>!v.has(x.id));
    const pool = left.length ? left : stops;
    if(pos) return pool.reduce((a,b)=>dist(pos,a)<dist(pos,b)?a:b).id;
    return pool[0].id;
  }

  /* ---------- Konum ---------- */
  /* Konum: önce hızlı kaba konum (Wi-Fi/baz), sonra hassas GPS. Zaman aşımı "izin yok" sayılmaz, tekrar denenir. */
  function gotPos(p){
    const fresh = !pos;
    pos = {lat:p.coords.latitude, lng:p.coords.longitude}; geoState='on';
    Store.set('lastpos', {lat:pos.lat, lng:pos.lng, t:Date.now()});
    Sky.setLocation && Sky.setLocation(pos);
    if(fresh && !picked && (!center || placeName==='Galata')) loadNear(pos.lat, pos.lng);
    if(!loadingNear) reorderByPos(fresh);
    checkArrival();
    if(!manual && !Voice.id && !loadingNear) selected = autoPick();
    if(App.tab==='gezi') App.refresh();
  }
  function locate(){
    if(!navigator.geolocation){ geoState='denied'; return App.refresh(); }
    if(watching) return;
    geoState='wait'; App.refresh(); watching = true;
    /* Son bilinen konum yarım saatten yeniyse hemen onunla başla */
    const last = Store.get('lastpos', null);
    if(!pos && last && Date.now()-last.t < 30*60e3) gotPos({coords:{latitude:last.lat, longitude:last.lng}});
    const fail = e => {
      if(e && e.code===1){ geoState='denied'; watching=false; App.refresh(); return; }
      if(!pos){ geoState='wait'; App.refresh(); }
    };
    navigator.geolocation.getCurrentPosition(gotPos, ()=>{}, {enableHighAccuracy:false, maximumAge:300000, timeout:6000});
    const watch = () => navigator.geolocation.watchPosition(gotPos, e=>{
      fail(e); if(e && e.code!==1){ navigator.geolocation.clearWatch(wid); setTimeout(()=>{ wid = watch(); }, 2500); }
    }, {enableHighAccuracy:true, maximumAge:5000, timeout:15000});
    let wid = watch();
  }

  /* ---------- Künye: yapılış yılı, mimar, yaptıran (Vikidata; yoksa hiç yazılmaz, uydurulmaz) ---------- */
  const FACTS = {};
  function wdSite(s){
    if(s.tags && s.tags.wikidata) return {ids:s.tags.wikidata};
    if(s.wiki && s.title) return {sites:lang+'wiki', titles:s.title};
    if(s.wp && /^(tr|en):/.test(s.wp)){ const [pre, ...r] = s.wp.split(':'); return {sites:pre+'wiki', titles:r.join(':')}; }
    if(s.wp && !s.osm) return {sites:'trwiki', titles:s.wp};
    return null;
  }
  async function loadFacts(s){
    const k = s.id+'|'+lang; if(FACTS[k] !== undefined) return; FACTS[k] = null;
    const q = wdSite(s); if(!q) return;
    try{
      const W = async p => (await fetch('https://www.wikidata.org/w/api.php?' + new URLSearchParams({action:'wbgetentities', format:'json', origin:'*', ...p}))).json();
      const j = await W({...q, props:'claims'}); const e = Object.values(j.entities||{})[0]; if(!e || !e.claims) return;
      const C = e.claims, ids = p => (C[p]||[]).map(c=>c.mainsnak?.datavalue?.value?.id).filter(Boolean).slice(0,2);
      const t = (C.P571||C.P1619||[])[0]?.mainsnak?.datavalue?.value; let yil = '';
      if(t && /^\+\d+/.test(t.time) && t.precision >= 9) yil = String(+t.time.slice(1,5));
      else if(t && /^\+\d+/.test(t.time) && t.precision === 7) yil = (lang==='tr' ? (Math.floor(+t.time.slice(1,5)/100)+1)+'. yüzyıl' : (Math.floor(+t.time.slice(1,5)/100)+1)+'th century');
      const a = ids('P84'), by = ids('P88'), all2 = [...a, ...by];
      let L = {};
      if(all2.length){ const j2 = await W({ids:all2.join('|'), props:'labels', languages:lang+'|tr|en'});
        Object.entries(j2.entities||{}).forEach(([id,x])=>{ const lb = x.labels||{}; L[id] = (lb[lang]||lb.tr||lb.en||{}).value; }); }
      const f = {yil, mimar:a.map(i=>L[i]).filter(Boolean).join(', '), by:by.map(i=>L[i]).filter(Boolean).join(', ')};
      if(f.yil || f.mimar || f.by){ FACTS[k] = f; App.refresh(); }
    }catch(err){ delete FACTS[k]; }
  }
  function factsLine(s){ const f = FACTS[s.id+'|'+lang]; if(!f) return ''; const tr = lang==='tr';
    return [f.yil ? (tr?'Yapılış ':'Built ')+f.yil : '', f.mimar ? (tr?'Mimar: ':'Architect: ')+f.mimar : '', f.by ? (tr?'Yaptıran: ':'Commissioned by: ')+f.by : ''].filter(Boolean).join(' · '); }
  function factsSay(s){ const f = FACTS[s.id+'|'+lang]; if(!f) return ''; const tr = lang==='tr', ad = txt(s).ad;
    return tr ? [f.yil ? `${ad}, ${f.yil}${/yüzyıl/.test(f.yil)?'da':' yılında'} yapıldı.` : '', f.mimar ? `Mimarı ${f.mimar}.` : '', f.by ? `Yaptıran ${f.by}.` : ''].filter(Boolean).join(' ')
              : [f.yil ? `${ad} was built in ${f.yil}.` : '', f.mimar ? `Architect: ${f.mimar}.` : '', f.by ? `Commissioned by ${f.by}.` : ''].filter(Boolean).join(' '); }
  /* Rehberle yürü: açıkken bir durağa varınca kendiliğinden anlatır (ekran açık olmalı) */
  let guide = false;
  /* Sıradaki durağın kısa tanıtımı: adı, uzaklığı, künyesi ve ilk cümlesi (gitmeden önce bilgi) */
  function nextStop(after){ const v = visited(), i = after ? stops.findIndex(x=>x.id===after.id) : -1;
    return stops.slice(i+1).find(x=>!v.has(x.id)) || stops.find(x=>!v.has(x.id) && (!after || x.id!==after.id)); }
  function previewText(n){ const tr = lang==='tr', t = txt(n), d = pos ? Math.round(dist(pos,n)/10)*10 : 0;
    const fs = firstSentence(t.metin||'');
    return (tr ? `Sıradaki durak ${t.ad}${d?`, yaklaşık ${d} metre`:''}. ` : `Next stop: ${t.ad}${d?`, about ${d} metres`:''}. `) + [factsSay(n), fs].filter(Boolean).join(' '); }
  function sayNext(after){ const n = nextStop(after); if(!n){ return; } loadFacts(n); setTimeout(()=>{ if(guide && !Voice.id) Voice.speak('pre-'+n.id, previewText(n)); }, 600); }
  function guideText(s){ return [factsSay(s), txt(s).metin].filter(Boolean).join(' '); }
  function checkArrival(){
    if(!pos || loadingNear) return;
    const v = visited();
    const rad = s => { let m = 45; stops.forEach(o=>{ if(o!==s) m = Math.min(m, Math.max(15, dist(s,o)*0.6)); }); return m; };
    const hit = stops.filter(s=>!v.has(s.id) && dist(pos,s) <= rad(s)).sort((a,b)=>dist(pos,a)-dist(pos,b))[0];
    for(const s of (hit?[hit]:[])){
      v.add(s.id); setVisited(v); logVisit(s);
      if(navigator.vibrate) navigator.vibrate([120,60,120]);
      toast(T().arrived(txt(s).ad), 3000);
      if(guide){ selected = s.id; manual = false; storyOpen = true; Voice.speak(s.id, guideText(s), ()=>sayNext(s)); }
      else if(!Voice.id){ selected = s.id; manual = false; storyOpen = false; }
      if(v.size === stops.length) setTimeout(()=>toast(T().routeDone, 3500), 3200);
    }
  }
  function logVisit(s){ Journal.addVisit({id:s.id, ad:txt(s).ad, place:placeName, lat:s.lat, lng:s.lng, img:s.img||''}); }

  function toggleVisited(id){
    const v = visited(), s = all().find(x=>x.id===id); if(!s) return;
    if(v.has(id)){ v.delete(id); Journal.removeVisit(id); }
    else { v.add(id); logVisit(s); if(!s.far && v.size>=stops.length) toast(T().routeDone, 3000); }
    setVisited(v); App.refresh();
  }

  /* ---------- Harita ---------- */
  const FALLBACK_STYLE = {version:8, sources:{}, layers:[{id:'bg', type:'background', paint:{'background-color':'#14100f'}}]};
  /* OpenFreeMap (anahtarsız, ticari kullanıma açık) "Positron" stilini uygulamanın koyu rengine boyar */
  async function darkStyle(){
    const st = await (await fetch('https://tiles.openfreemap.org/styles/positron')).json();
    st.layers.forEach(l=>{
      const id = l.id||'', p = (l.paint = l.paint||{});
      if(l.type==='background') p['background-color'] = '#14100f';
      else if(l.type==='fill' || l.type==='fill-extrusion'){
        const c = /water/.test(id) ? '#0f1a22' : /park|wood|grass|green|landcover|landuse/.test(id) ? '#171b15' : /build/.test(id) ? '#241d1a' : '#1a1513';
        p[l.type==='fill'?'fill-color':'fill-extrusion-color'] = c;
        if(l.type==='fill') delete p['fill-outline-color'];
      }
      else if(l.type==='line'){
        p['line-color'] = /water/.test(id) ? '#16232d' : /boundary|admin/.test(id) ? '#2a2320' : /rail|transit/.test(id) ? '#2b2420' : '#3d322d';
      }
      else if(l.type==='symbol'){
        p['text-color'] = '#d9cbc1'; p['text-halo-color'] = '#0c090c'; p['text-halo-width'] = 1.2;
        p['icon-opacity'] = 0;
        if(l.layout && l.layout['text-field']){
          const L = (typeof lang!=='undefined' && lang==='en') ? 'en' : 'tr';
          l.layout['text-field'] = L==='en' ? ['coalesce',['get','name_en'],['get','name']] : ['coalesce',['get','name:tr'],['get','name']];
        }
      }
    });
    /* 3B binalar: yakınlaşınca yükselir, yükseklik arttıkça sıcak tona döner */
    const firstSym = st.layers.findIndex(l=>l.type==='symbol');
    const b3d = {id:'b3d', type:'fill-extrusion', source:'openmaptiles', 'source-layer':'building', minzoom:14.5,
      paint:{'fill-extrusion-color':['interpolate',['linear'],['coalesce',['get','render_height'],8],0,'#2b221f',25,'#3a2c26',80,'#523b30'],
        'fill-extrusion-height':['interpolate',['linear'],['zoom'],14.5,0,15.6,['coalesce',['get','render_height'],8]],
        'fill-extrusion-base':['coalesce',['get','render_min_height'],0], 'fill-extrusion-opacity':.88}};
    if(st.sources && st.sources.openmaptiles) st.layers.splice(firstSym<0?st.layers.length:firstSym, 0, b3d);
    return st;
  }
  const calm = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  function flyStop(s, ms){
    if(!map) return;
    map.flyTo({center:[s.lng,s.lat], zoom:17.2, pitch:calm()?0:58, bearing:calm()?0:(map.getBearing()+18)%360,
      duration:calm()?0:(ms||1600), essential:true, padding:{bottom:120}});
  }
  /* Turu izle: kamera durakları sırayla gezer; haritaya dokununca durur */
  let tourT = null;
  function stopTour(){ if(tourT){ clearTimeout(tourT); tourT = null; } const b=$('mapTour'); if(b) b.classList.remove('on'); }
  function playTour(){
    if(tourT){ stopTour(); return; }
    if(!stops.length || !map) return;
    setFull(true); $('mapTour').classList.add('on');
    let i = 0;
    const step = () => {
      if(i >= stops.length){ stopTour(); hidePop(); map.easeTo({pitch:0, bearing:0, duration:900}); needFit = true; setTimeout(drawMap, 950); return; }
      const s = stops[i++]; selectQuiet(s.id); flyStop(s, 2200);
      tourT = setTimeout(()=>{ showPop(s); tourT = setTimeout(step, 3600); }, 2300);
    };
    step();
  }
  function initMap(){
    if(map || !window.maplibregl) return;
    map = new maplibregl.Map({container:'map', style:FALLBACK_STYLE, center:[28.9741, 41.0256], zoom:15, minZoom:11, maxZoom:18.5,
      attributionControl:false, dragRotate:false, pitchWithRotate:true, maxPitch:65, fadeDuration:0});
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.AttributionControl({compact:true,
      customAttribution:'<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}));
    const addLine = () => {
      if(map.getSource('rt')) return;
      map.addSource('rt', {type:'geojson', data:{type:'FeatureCollection', features:[]}});
      map.addLayer({id:'rtglow', type:'line', source:'rt', layout:{'line-cap':'round','line-join':'round'},
        paint:{'line-color':'#e8794a', 'line-width':12, 'line-opacity':.16, 'line-blur':6}});
      map.addLayer({id:'rt', type:'line', source:'rt', layout:{'line-cap':'round','line-join':'round'},
        paint:{'line-color':'#e8794a', 'line-width':3.5, 'line-opacity':.9, 'line-dasharray':[0.4, 2.2]}});
    };
    map.on('click', () => hidePop());
    ['dragstart','zoomstart'].forEach(ev=>map.on(ev, e=>{ if(e.originalEvent) stopTour(); }));
    map.on('load', () => {
      addLine(); mapReady = true; drawMap();
      darkStyle().then(st => { map.setStyle(st); map.once('styledata', ()=>{ const t=setInterval(()=>{ if(map.isStyleLoaded()){ clearInterval(t); addLine(); drawMap(); } }, 60); setTimeout(()=>clearInterval(t), 6000); }); }).catch(()=>{});
    });
  }
  function pinEl(html, cls, onClick){
    const el = document.createElement('div'); el.innerHTML = `<div class="${cls}">${html}</div>`;
    if(onClick) el.addEventListener('click', e=>{ e.stopPropagation(); onClick(); });
    return el;
  }
  /* Harita: işaretler yalnızca durak/seçim/ziyaret değişince yeniden kurulur; konum noktası yerinde kayar */
  let mapKey = '', meMarker = null, mapPop = null, lastSel = null, popOpen = false;
  function walkLink(s){
    const ll = x => `${x.lat.toFixed(6)},${x.lng.toFixed(6)}`;
    return 'https://www.google.com/maps/dir/?api=1' + (pos?`&origin=${ll(pos)}`:'') + `&destination=${ll(s)}&travelmode=walking`;
  }
  function showPop(s){
    const box = $('mapPop'); if(!box) return; const u = T(), t = txt(s);
    const d = pos ? fmt(dist(pos,s)) : '';
    box.innerHTML = `<button class="x" aria-label="${esc(u.close||'Kapat')}">×</button>
      ${s.img?`<div class="ph" style="background-image:url('${esc(s.img)}')"></div>`:`<div class="ph ltr">${esc((t.ad||'?')[0])}</div>`}
      <div class="tx"><b>${esc(t.ad)}</b><span>${s.gizli?'★ ':''}${esc(t.kisa||'')}${d?' · '+d:''}</span>
        <div class="bt"><button class="go1">${esc(u.listen||'Dinle')}</button><a class="go2" target="_blank" rel="noopener" href="${walkLink(s)}">${esc(u.directions||'Yol tarifi')}</a></div></div>`;
    box.hidden = false; popOpen = true;
    box.querySelector('.x').onclick = e => { e.stopPropagation(); stopTour(); hidePop(); };
    box.querySelector('.go1').onclick = () => { stopTour(); hidePop(); setFull(false); if(selected!==s.id){ Voice.stop(); storyOpen=false; } selected=s.id; manual=true; App.refresh();
      window.scrollTo({top:0, behavior:'smooth'}); setTimeout(()=>play(s.id), 350); };
  }
  function hidePop(){ const b=$('mapPop'); if(b) b.hidden = true; popOpen = false; }
  function setFull(on){
    const card = document.querySelector('.mapcard'); if(!card) return;
    /* Tam ekranda kart body'ye taşınır: üstteki bulanık/transformlu kutular sabit konumu bozmasın */
    if(on && !setFull.home){ setFull.home = card.parentNode; setFull.next = card.nextSibling; document.body.appendChild(card); }
    if(!on && setFull.home){ setFull.home.insertBefore(card, setFull.next); setFull.home = null; }
    document.body.classList.toggle('mapfull', on); document.body.style.overflow = on ? 'hidden' : '';
    const b = $('mapFull'); if(b) b.setAttribute('aria-pressed', on?'true':'false');
    if(map) setTimeout(()=>{ map.resize(); }, 60);
  }
  function drawMap(){
    if(!map){ initMap(); return; }
    if(!mapReady) return;
    map.resize();
    const v = visited();
    const key = [placeName, selected, extras.map(e=>e.id).join(','), stops.map(s=>s.id+(v.has(s.id)?'v':'')+(s.img?'i':'')).join(','), far.map(s=>s.id).join(',')].join('|');
    if(key !== mapKey){
      mapKey = key;
      mapMarkers.forEach(m=>m.remove()); mapMarkers = [];
      /* Çizgi yalnızca yürünebilir kısa rotada: uzun ilçe listesinde karışık zikzak çizmez */
      const line = stops.length <= 12 ? stops.map(s=>[s.lng, s.lat]) : [];
      const src = map.getSource('rt');
      if(src) src.setData({type:'FeatureCollection', features: line.length>1 ? [{type:'Feature', geometry:{type:'LineString', coordinates:line}}] : []});
      const placed = [];
      const put = (el, lng, lat) => {
        const near = placed.filter(q=>dist({lat,lng},{lat:q[1],lng:q[0]}) < 40).length;
        placed.push([lng,lat]);
        mapMarkers.push(new maplibregl.Marker({element:el, anchor:'center', offset:[near*20, near*-20]}).setLngLat([lng,lat]).addTo(map));
      };
      const tap = s => () => { stopTour(); selectQuiet(s.id); showPop(s); flyStop(s); };
      stops.forEach((s,i)=>{
        const cls = 'pin' + (v.has(s.id)?' visited':'') + (s.id===selected?' sel':'') + (s.gizli?' gizli':'');
        const inner = s.img && !v.has(s.id) ? `<i style="background-image:url('${esc(s.img)}')"></i><em>${i+1}</em>` : (v.has(s.id)?'✓':i+1);
        put(pinEl(inner, cls + (s.img && !v.has(s.id) ? ' ph' : ''), tap(s)), s.lng, s.lat);
      });
      extras.forEach(s=>{ put(pinEl('+', 'pin via' + (s.id===selected?' sel':''), tap(s)), s.lng, s.lat); });
      far.forEach(s=>{
        const cls = 'pin far' + (v.has(s.id)?' visited':'') + (s.id===selected?' sel':'');
        put(pinEl('★', cls, tap(s)), s.lng, s.lat);
      });
    }
    if(pos){
      if(!meMarker) meMarker = new maplibregl.Marker({element:pinEl('', 'me'), anchor:'center'});
      meMarker.setLngLat([pos.lng, pos.lat]).addTo(map);
    }
    const line = stops.map(s=>[s.lng, s.lat]);
    if(needFit){
      hidePop();
      const pts = line.concat(pos && mode!=='galata' && dist(pos, stops[0]) < 8000 ? [[pos.lng,pos.lat]] : []);
      if(pts.length){
        const bb = pts.reduce((b,p)=>b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
        map.fitBounds(bb, {padding:{top:50,bottom:50,left:46,right:46}, maxZoom:16, duration:0});
      }
      needFit = false; lastSel = selected;
    } else if(selected !== lastSel){
      /* Seçilen durak haritada görünmüyorsa oraya kay */
      lastSel = selected; const s = all().find(x=>x.id===selected);
      if(s && !map.getBounds().contains([s.lng, s.lat])) map.easeTo({center:[s.lng,s.lat], duration:500});
    }
  }
  function selectQuiet(id){
    if(id!==selected){ Voice.stop(); storyOpen=false; }
    selected = id; manual = true; App.refresh();
  }
  function select(id){
    if(id!==selected){ Voice.stop(); storyOpen=false; }
    selected = id; manual = true; App.refresh(); window.scrollTo({top:0, behavior:'smooth'});
  }

  /* ---------- Kamera ile tanıma ---------- */
  function openCamera(){
    Cam.open('gezi', {
      onShot: async (b64, thumb) => {
        const near = pos ? `The user is at latitude ${pos.lat.toFixed(5)}, longitude ${pos.lng.toFixed(5)}${placeName?` (${placeName})`:''}.` : 'The user is probably in Türkiye.';
        const dil = lang==='tr' ? 'Türkçe' : 'English';
        const prompt = `${near} Look at the photo and identify the main thing in it: a landmark, building, street, monument, sign, plant, animal or object.
Write in ${dil}. Return ONLY JSON: {"ad": "short name", "kisa": "one short line", "metin": "about 90-120 words told like a friendly tour guide: what it is and its history or the most interesting facts", "emin": true/false}.
If you cannot identify it confidently, set "emin": false, describe what you see and say honestly that you are not sure. Never invent dates or facts. Never identify real people from their faces; if people are in the photo, ignore them and talk only about the place or object.`;
        const r = await AI.ask([{text:prompt},{inline_data:{mime_type:'image/jpeg',data:b64}}], {json:true});
        if(!r.ad || !r.metin) throw new Error('bad');
        r._shot = 'data:image/jpeg;base64,' + b64;
        Journal.addSeen({ad:r.ad, kisa:r.kisa||'', metin:r.metin, emin:r.emin!==false, img:thumb, place:placeName});
        return r;
      },
      onResult: r => {
        const u = T();
        if(r.hata) return `<div class="tag">${esc(u.errTitle)}</div><h2>${esc(u.errTitle)}</h2><div class="story">${esc(r.why==='offline'?u.aiOffline:r.why==='rate'?u.aiBusy:u.aiErr)}</div>`;
        return `<div class="tag">${esc(r.emin===false?u.unsure:u.seen)}</div><h2>${esc(r.ad)}</h2>
          ${r.kisa?`<div class="meta" style="color:var(--ink3);font-size:14px">${esc(r.kisa)}</div>`:''}
          ${playButton('cam', r.metin, Share.button('cam'))}<div class="story">${esc(r.metin)}</div>`;
      },
      onShare: r => {
        if(r.hata) return;
        const u = T();
        Share.go({text:u.shSeen(r.ad), cardOpts:{eyebrow:u.cardSeen + (placeName?' · '+placeName:''), title:r.ad, line:r.kisa||'', img:r._shot}});
      }
    });
  }

  /* ---------- Çizim ---------- */
  /* Üst kart: sağa sola kaydırınca / oklara basınca sıradaki-önceki durak */
  let slideDir = 0;
  function stepStop(dir){
    if(stops.length < 2) return;
    const i = stops.findIndex(x=>x.id===selected); if(i<0) return;
    const n = stops[(i + dir + stops.length) % stops.length];
    if(Voice.id && Voice.id!==n.id) Voice.stop();
    storyOpen = false; manual = true; selected = n.id; slideDir = dir; App.refresh();
  }
  let swX = null, swY = 0;
  function bindSwipe(){
    const el = $('now'); if(!el || el.dataset.sw) return; el.dataset.sw = '1';
    el.addEventListener('touchstart', e => { if(!e.target.closest('.media')) { swX = null; return; } swX = e.touches[0].clientX; swY = e.touches[0].clientY; }, {passive:true});
    el.addEventListener('touchend', e => {
      if(swX===null) return; const t = e.changedTouches[0], dx = t.clientX - swX, dy = t.clientY - swY; swX = null;
      if(Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) stepStop(dx < 0 ? 1 : -1);
    }, {passive:true});
  }
  function reportLink(s, t){
    const ver = (document.getElementById('ver')||{}).textContent || '';
    const sub = (lang==='tr'?'Gep Gep düzeltme: ':'Gep Gep correction: ') + t.ad;
    const body = (lang==='tr'?'Yer: ':'Place: ') + t.ad + ' (' + placeName + ')\n' + (lang==='tr'?'Konum: ':'Location: ') + s.lat.toFixed(5) + ', ' + s.lng.toFixed(5) + '\n' + (lang==='tr'?'Sürüm: ':'Version: ') + ver + '\n\n' + (lang==='tr'?'Hatalı olan:\n':'What is wrong:\n');
    return 'mailto:' + esc(GEP.contact||'') + '?subject=' + encodeURIComponent(sub) + '&body=' + encodeURIComponent(body);
  }
  /* Süreye göre rota: sıradaki duraklardan hangileri seçilen süreye sığar (yürüyüş ~4 km/s, durak başına 10 dk) */
  let budget = Store.get('budget', 0);
  function budgetFit(min){
    let t = 0, n = 0, m = 0, prev = pos || stops[0];
    for(const x of stops){ const leg = prev ? dist(prev, x) : 0, add = leg/70 + 10; if(n >= 1 && t + add > min) break; t += add; m += leg; n++; prev = x; }
    return {n, t:Math.round(t/5)*5, m};
  }
  function renderBudget(){
    const el = $('budget'); if(!el) return;
    if(stops.length < 3 || finding()){ el.innerHTML = ''; return; }
    const opts = [[0, lang==='tr'?'Hepsi':'All'], [60, lang==='tr'?'1 saat':'1 hour'], [120, lang==='tr'?'2 saat':'2 hours'], [180, lang==='tr'?'3 saat':'3 hours']];
    const fit = budget ? budgetFit(budget) : null;
    el.innerHTML = `<div class="chips">${opts.map(([m,l])=>`<button data-b="${m}" class="${budget===m?'on':''}">${l}</button>`).join('')}</div>` +
      (fit ? `<p>${lang==='tr' ? `Vaktin ${budget/60} saat: ilk <b>${fit.n} durak</b> yeter, yaklaşık ${fit.t} dk ve ${fmt(fit.m)} yürüyüş.` : `With ${budget/60} h: the first <b>${fit.n} stops</b> fit, about ${fit.t} min and ${fmt(fit.m)} of walking.`}</p>` : `<p>${lang==='tr'?'Ne kadar vaktin var? Seç, rotayı ona göre kısaltayım.':'How much time do you have? Pick and I will shorten the route.'}</p>`);
    el.querySelectorAll('[data-b]').forEach(b=>b.onclick = () => { budget = +b.dataset.b; Store.set('budget', budget); App.refresh(); });
  }
  /* Yakında eczane, hastane, tuvalet */
  let urgentKey = '', urgentState = 'idle';
  function renderUrgent(){
    const box = $('urgent'); if(!box) return;
    const c0 = pos || center || stops[0];
    if(!c0 || finding()){ box.hidden = true; return; }
    const k = snap(c0.lat)+','+snap(c0.lng)+lang; box.hidden = false;
    if(k === urgentKey && urgentState !== 'idle') return;
    urgentKey = k; urgentState = 'idle';
    box.innerHTML = `<button class="urgbtn" id="urgGo"><b>${lang==='tr'?'Yakında eczane, hastane, tuvalet':'Pharmacy, hospital, toilets nearby'}</b><span>${lang==='tr'?'Acil lazım olursa tek dokunuşla göster':'Show them in one tap'}</span></button>`;
    $('urgGo').onclick = () => loadUrgent(c0, k);
  }
  async function loadUrgent(c0, k){
    const box = $('urgent'), la = snap(c0.lat), lo = snap(c0.lng), tr = lang==='tr';
    urgentState = 'load'; box.innerHTML = `<h4>${tr?'Yakında acil yerler':'Nearby essentials'}</h4><p class="muted">${tr?'Aranıyor…':'Looking…'}</p>`;
    let els = null;
    try{
      const q = `[out:json][timeout:15];(nwr(around:1500,${la},${lo})["amenity"~"^(pharmacy|toilets)$"];nwr(around:4000,${la},${lo})["amenity"="hospital"];);out center tags 250;`;
      els = await overpass(q, 12000);
    }catch(e){ try{ els = await nomEls(['pharmacy','hospital','public toilet'], c0.lat, c0.lng, 3); }catch(e2){ els = null; } }
    if(urgentKey !== k) return;
    const call = `<a class="sos" href="tel:112">${tr?'Acil durumda 112’yi ara':'In an emergency call 112'}</a>`;
    if(!els){ urgentState = 'idle'; box.innerHTML = `<h4>${tr?'Yakında acil yerler':'Nearby essentials'}</h4><p class="muted">${tr?'Harita servisi şu an cevap vermedi.':'The map service did not respond.'}</p><button class="eatmore" id="urgRetry">${tr?'Tekrar dene':'Try again'}</button>${call}`; $('urgRetry').onclick = () => loadUrgent(c0, k); return; }
    const ref = pos && dist(pos, c0) < 3000 ? pos : c0;
    const mk = [['pharmacy', tr?'Eczane':'Pharmacy', tr?'Eczane':'Pharmacy'], ['hospital', tr?'Hastane':'Hospital', tr?'Hastane':'Hospital'], ['toilets', tr?'Tuvalet':'Toilet', tr?'Umumi tuvalet':'Public toilet']];
    const groups = mk.map(([a, title, fb]) => {
      const seen = new Set(), list = els.filter(e=>e.tags && e.tags.amenity===a).map(e=>{ const la2 = e.lat ?? e.center?.lat, lo2 = e.lon ?? e.center?.lon; if(!la2||!lo2) return null;
        return {name:e.tags.name||fb, lat:la2, lng:lo2, d:dist(ref,{lat:la2,lng:lo2})}; }).filter(Boolean).sort((x,y)=>x.d-y.d)
        .filter(x=>{ const kk = x.name+Math.round(x.lat*2000)+Math.round(x.lng*2000); if(seen.has(kk)) return false; seen.add(kk); return true; }).slice(0,3);
      return list.length ? `<div class="ug"><b>${title}</b>${list.map(x=>`<a class="eat" target="_blank" rel="noopener" href="${walkLink(x)}"><span class="t"><b>${esc(x.name)}</b></span><span class="d">${fmt(x.d)}</span></a>`).join('')}</div>` : '';
    }).join('');
    urgentState = 'done';
    box.innerHTML = `<h4>${tr?'Yakında acil yerler':'Nearby essentials'}</h4>${groups || `<p class="muted">${tr?'Çevrede kayıtlı yer bulunamadı.':'No recorded places around here.'}</p>`}${call}<small>${tr?'Harita verisinden (© OpenStreetMap). Nöbetçi olup olmadığını ve açık olduğunu gitmeden kontrol et.':'From map data (© OpenStreetMap). Check opening hours and on-duty status before you go.'}</small>`;
  }
  /* Gezdiklerim: kayıtlı (internetsiz) rotalar ve gezilen yerlerin haritası */
  function renderMine(){
    const tr = lang==='tr', routes = Journal.routes(), blk = $('savedBlock'); if(!blk) return;
    blk.hidden = !routes.length;
    if(routes.length){
      $('savedBTitle').textContent = tr ? 'Kayıtlı rotalar' : 'Saved routes'; $('savedBMeta').textContent = tr ? 'internetsiz açılır' : 'opens offline';
      $('savedList').innerHTML = routes.map(r=>`<button class="stop" data-sr="${esc(r.key)}"><span class="th"><b>🗺</b></span><span class="t"><b>${esc(r.place)}</b><span>${esc(T().stopsN(r.stops.length))}</span></span></button>`).join('');
      $('savedList').querySelectorAll('[data-sr]').forEach(b=>b.onclick = () => { const r = Journal.routes().find(x=>x.key===b.dataset.sr); if(r){ openSaved(r); window.scrollTo({top:0, behavior:'smooth'}); } });
    }
    if(typeof Log !== 'undefined' && Log.drawVisitMap) Log.drawVisitMap(Journal.visits());
  }
  let lastKey = '';
  const finding = () => !picked && placeName==='Galata' && (loadingNear || (geoState==='wait' && !pos));
  function render(){
    bindSwipe();
    const u = T(), v = visited();
    const km = routeLength();
    if(finding()){   /* Konum aranırken Galata yazmasın */
      $('place').textContent = u.findTitle; $('eyebrow').textContent = u.findEyebrow; $('intro').textContent = u.findIntro;
    } else {
      $('place').textContent = placeName;
      $('eyebrow').textContent = mode==='galata' ? u.eyebrow : u.eyebrowNear;
      $('intro').textContent = placeName==='Galata' ? u.intro : u.introNear(stops.length, fmt(km), km < 6000);
    }
    $('routeTitle').textContent = u.route; $('routeMeta').textContent = u.stopsN(stops.length);
    $('mapTitle').textContent = u.mapTitle; $('mapMe').textContent = pos ? u.mapMe : '';
    renderSemt(); renderBudget(); renderUrgent();
    { const c0 = pos || center || stops[0]; if(c0) loadWx(c0.lat, c0.lng); renderWx(u); }
    $('q').placeholder = u.searchPh; $('qBtn').textContent = u.searchBtn;
    $('camBtn').innerHTML = ICON.camera + esc(u.cam);
    $('mapBtn').innerHTML = ICON.nav + esc(u.mapBtn); $('mapBtn').href = mapsLink();
    $('sample').textContent = '';   /* Galata artık semt şeridinde */
    $('resetRoute').textContent = u.resetRoute;
    const isSaved = Journal.routes().some(r=>r.key===routeKey()+'-'+lang);
    $('guideBtn').textContent = guide ? (lang==='tr'?'Rehber açık · kapat':'Guide on · turn off') : (lang==='tr'?'Rehberle yürü':'Walk with the guide'); $('guideBtn').classList.toggle('on', guide);
    $('saveRoute').textContent = isSaved ? u.saved : u.saveRoute; $('saveRoute').classList.toggle('done', isSaved);

    if(loadingNear){
      $('now').className='card now'; $('now').innerHTML=`<div class="loading"><i></i>${esc(u.searching)}</div>`;
      $('route').innerHTML=''; $('far').innerHTML=''; $('farBlock').style.display='none';
      $('progress').className='progress'; $('locate').style.display='none'; $('note').textContent='';
      return;
    }

    /* ilerleme */
    const doneN = stops.filter(s=>v.has(s.id)).length;
    $('progress').className = 'progress' + (doneN ? ' on' : '');
    $('progress').innerHTML = `<div class="bar"><i style="width:${Math.round(doneN/stops.length*100)}%"></i></div>
      <div class="txt"><span>${esc(u.progress(doneN, stops.length))}</span>${doneN===stops.length?`<b>${esc(u.progressDone)}</b>`:''}</div>
      ${doneN===stops.length?`<button class="donebtn" data-share="route">${ICON.share}${esc(u.shareDoneBtn)}</button>`:''}`;

    /* durak kartı */
    const s = all().find(x=>x.id===selected) || stops[0], t = txt(s);
    if(s.wiki) ensureGuide(s);
    const d = pos ? dist(pos, s) : null, isHere = d!==null && d < 60, isDone = v.has(s.id);
    const firstLeft = stops.find(x=>!v.has(x.id));
    let label;
    if(isDone) label = u.visitedTag;
    else if(isHere) label = u.here;
    else if(s.far) label = `${u.farTitle} · ${fmt(d!==null?d:dist(center||s, s))}`;
    else if(pos && !manual) label = u.nearest;
    else if(pos) label = fmt(d)+' '+u.away;
    else label = (firstLeft && firstLeft.id===s.id && doneN) ? u.next : (stops[0].id===s.id ? u.first : u.next);
    const idx = stops.findIndex(x=>x.id===s.id), fresh = lastKey !== s.id; lastKey = s.id;
    $('now').className = 'card now' + (isHere && !isDone ? ' here' : '') + (isDone ? ' done' : '');
    $('now').innerHTML = `
      <div class="media ${s.img?'':'ph'}" data-k="${esc(s.id)}">
        ${s.img?`<img class="pic ${fresh?'in':''}" src="${esc(s.img)}" alt="" onerror="this.parentNode.classList.add('ph');this.remove()">`:`<span class="mono">${esc(t.ad.charAt(0))}</span>`}
        <div class="shade"></div>
        ${s.img&&s.pic?`<a class="credit" href="${esc(s.pic.page)}" target="_blank" rel="noopener">${esc(u.photoBy)} ${esc(s.pic.by)} · ${esc(s.pic.lic)}</a>`:''}
        <div class="tag">${esc(label)}</div>
        ${idx>=0?`<div class="pos">${idx+1} / ${stops.length}</div>`:''}
        ${idx>=0 && stops.length>1?`<button class="nav prev" data-step="-1" aria-label="${esc(u.prevStop)}">${ICON.chev}</button><button class="nav next" data-step="1" aria-label="${esc(u.nextStop)}">${ICON.chev}</button>`:''}
        <div class="cap ${fresh?'in':''}"><h2>${esc(t.ad)}</h2>
          <div class="meta">${s.gizli?'★ ':''}${esc(t.kisa)}${d!==null && !isHere && !s.far ? ' · '+fmt(d) : ''}</div></div>
      </div>
      ${factsLine(s) ? `<div class="facts">${esc(factsLine(s))}</div>` : ''}
      <div class="row">
        <button class="play" data-play="${esc(s.id)}">${Voice.is(s.id)?ICON.pause:ICON.play}<b>${esc(Voice.is(s.id)?u.stop:u.listen)}</b><span>${minutes(t.metin)} ${esc(String(u.minutes).split(" ")[0])}</span></button>
        ${Share.button('stop')}
        <button class="check ${isDone?'on':''}" id="check" aria-label="${esc(isDone?u.unmark:u.markVisited)}" title="${esc(isDone?u.unmark:u.markVisited)}">${ICON.check}</button>
      </div>
      <div class="story ${storyOpen?'open':''}">${esc(t.metin)}${s.wiki?`<div class="src">${esc(t.rehber?u.srcAi:u.src)}</div>`:''}</div>
      <button class="toggle" id="toggle">${esc(storyOpen?u.hide:u.read)}</button>
      <a class="report" href="${reportLink(s, t)}">${lang==='tr'?'Yanlış bilgi var mı? Bildir':'Spot a mistake? Report it'}</a>`;
    $('now').querySelectorAll('[data-step]').forEach(b=>b.onclick = e => { e.stopPropagation(); stepStop(+b.dataset.step); });
    const md = $('now').querySelector('.media'); if(md && slideDir){ md.classList.add(slideDir>0?'from-r':'from-l'); slideDir = 0; }
    $('toggle').onclick = () => { storyOpen=!storyOpen; App.refresh(); };
    $('check').onclick = () => toggleVisited(s.id);

    /* konum düğmesi ve notlar */
    $('locate').style.display = geoState==='on' ? 'none' : 'flex';
    $('locate').innerHTML = ICON.target; $('locate').setAttribute('aria-label', geoState==='wait'?u.locating:u.locate); $('locate').classList.toggle('wait', geoState==='wait');
    $('note').textContent = geoState==='denied' ? u.denied : (netErr ? u.netErr : '');

    /* künye yükle (seçili durak) */
    if(s) loadFacts(s);
    /* rota listesi */
    const th = (x, inner) => `<span class="th ${x.img?'has':''}">${x.img?`<img src="${esc(x.img)}" alt="" loading="lazy" onerror="this.remove()">`:''}<b>${inner}</b></span>`;
    const fitN = budget && stops.length >= 3 ? budgetFit(budget).n : stops.length;
    /* uzun rotada ilk 3 durak görünür, gerisi "Tüm rotayı göster" ile 10'ar açılır */
    const rk = placeName+'|'+stops.length; if(render.rk !== rk){ render.rk = rk; render.rn = 3; }
    const si = stops.findIndex(x=>x.id===selected), rn = Math.max(render.rn, si+1);
    let rmb = $('routeMore'); if(!rmb){ rmb = document.createElement('button'); rmb.id = 'routeMore'; rmb.className = 'routemore'; $('route').after(rmb);
      rmb.onclick = () => { render.rn = (render.rnCur||3) + 10; App.refresh(); }; }
    render.rnCur = rn;
    const rleft = stops.length - rn; rmb.hidden = rleft <= 0;
    rmb.textContent = lang==='tr' ? `Tüm rotayı göster (${rleft} durak daha)` : `Show the whole route (${rleft} more stops)`;
    $('route').innerHTML = stops.slice(0, rn).map((x,i)=>{ const tx=txt(x), done=v.has(x.id); return `
      <button class="stop ${x.id===selected?'sel':''} ${done?'visited':''} ${i>=fitN?'over':''}" data-id="${x.id}">
        ${th(x, done?'✓':i+1)}
        <span class="t"><b>${esc(tx.ad)}${wxBadge(x)}</b><span>${x.gizli?"★ ":""}${esc(tx.kisa || (pos?fmt(dist(pos,x)):''))}</span></span>
        <span class="d">${pos && tx.kisa ? fmt(dist(pos,x)) : ''}</span>
      </button>${extras.filter(e=>e.seg===i).map(e=>{ const et=txt(e); return `
      <button class="stop via ${e.id===selected?'sel':''}" data-id="${e.id}"><span class="vi">+</span>
        <span class="t"><b>${esc(et.ad)}</b><span>${esc(u.onTheWay)} · ${esc(et.kisa)}</span></span></button>`; }).join('')}`; }).join('');

    /* biraz uzakta */
    $('farBlock').style.display = far.length ? 'block' : 'none';
    $('farTitle').textContent = u.farTitle; $('farMeta').textContent = u.farMeta;
    const ref = pos || center;
    $('far').innerHTML = far.map(x=>{ const tx=txt(x), done=v.has(x.id); return `
      <button class="stop ${x.id===selected?'sel':''} ${done?'visited':''}" data-id="${x.id}">
        ${th(x, done?'✓':'★')}
        <span class="t"><b>${esc(tx.ad)}</b><span>${x.gizli?"★ ":""}${esc(tx.kisa||'')}</span></span>
        <span class="d">${ref?fmt(dist(ref,x)):''}<br>${esc(ref && dist(ref,x)>3000?u.drive:u.walk)}</span>
      </button>`; }).join('');

    document.querySelectorAll('#route .stop, #far .stop').forEach(b=>b.onclick=()=>select(b.dataset.id));
    drawMap(); renderMine();
  }

  /* ---------- Galata durak fotoğrafları: Wikimedia Commons, yalnızca serbest lisanslı olanlar ----------
     Kabul: CC0, kamu malı, CC BY, CC BY-SA. Yazar ve lisans fotoğrafın üstünde gösterilir. */
  /* Her durak için Commons'ta elle seçilmiş KATEGORİ(ler): konu kesin, arama tahmini yok. */
  const GPIC = { kule:['Exterior of Galata Tower'], kamondo:['Camondo Stairs'], banka:['Ottoman Bank Museum','SALT (institution)'],
                 arap:['Arap Mosque'], mevlevi:['Galata Mevlevihanesi'] };
  const GPIN = { banka:['File:Ottoman Banks Archives and Research Centre.jpg'] };
  const LIC_OK = /^(cc0|public domain|pd[- ]|pdm|cc by(-sa)? \d)/i;
  const licRank = l => /^(cc0|public domain|pd|pdm)/i.test(l) ? 0 : /^cc by \d/i.test(l) ? 1 : 2;
  const plain = h => { const d = document.createElement('div'); d.innerHTML = String(h||''); return (d.textContent||'').replace(/\s+/g,' ').trim(); };
  async function loadGalataPics(){
    let changed = false;
    await Promise.all(GALATA.map(async s => {
      const key = 'pic4-'+s.id, hit = Store.get(key, null);
      if(hit){ s.img = hit.src; s.pic = hit; return; }
      const q = GPIC[s.id]; if(!q) return;
      try{
        const lists = await Promise.all(q.map(async cat => {
          const r = await fetch('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
            action:'query', format:'json', formatversion:'2', origin:'*', generator:'categorymembers', gcmtitle:'Category:'+cat, gcmtype:'file', gcmlimit:'60',
            prop:'imageinfo', iiprop:'url|extmetadata|size|mime', iiurlwidth:'900'}));
          return ((await r.json()).query||{}).pages || [];
        }));
        const pins = await Promise.all((GPIN[s.id]||[]).map(async t => {
          try{ const r = await fetch('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({
            action:'query', format:'json', formatversion:'2', origin:'*', titles:t, prop:'imageinfo', iiprop:'url|extmetadata|size|mime', iiurlwidth:'900'}));
            return ((await r.json()).query||{}).pages || []; }catch(e){ return []; } }));
        const pinned = new Set([].concat(...pins).map(p=>p.title));
        const pages = [].concat(...pins, ...lists);
        const ok = pages.map(p=>({p, ii:(p.imageinfo||[])[0]})).filter(({p,ii})=>{
          if(!ii || ii.mime!=='image/jpeg' || ii.width<1400) return false;
          if(!pinned.has(p.title) && (ii.width>ii.height*2.2 || ii.height>ii.width*1.9)) return false;
          const m = ii.extmetadata||{}, lic = (m.LicenseShortName||{}).value||'';
          if((m.NonFree||{}).value==='true' || /NC|ND/i.test(lic.replace(/CC BY-SA/i,''))) return false;
          return LIC_OK.test(lic) && !/map|plan|drawing|poster|engraving|painting|logo/i.test(p.title);
        }).map(o=>{ const t=(o.p.title+' '+plain(((o.ii.extmetadata||{}).ImageDescription||{}).value)).toLowerCase();
          o.sc = (/interior|inside|ceiling|spiral|elevator|restaurant|exhibit|detail|origami|library|shop|cemetery|grave|türbe|tomb|statue|night|snow|moon|close-?up|window|clock|plaque|inscription|sign\b|fire|flag|bird|cat\b|dog\b|person|portrait|people|crowd|model|ticket|cafe|menu/.test(t) ? 10 : 0)
               + (/exterior|view|skyline|panoram|sunset|dusk|from|tower of|kulesi|street|facade|mosque|camii|steps|merdiven|building|bina/.test(t) ? -3 : 0)
               + (o.ii.width >= o.ii.height*1.15 ? -2 : (o.ii.width < o.ii.height*0.9 ? 1 : 0));
          return o; })
        .map(o=>{ if(pinned.has(o.p.title)) o.sc = -100; return o; })
        .sort((x,y)=> x.sc-y.sc || licRank(x.ii.extmetadata.LicenseShortName.value)-licRank(y.ii.extmetadata.LicenseShortName.value) || x.p.index-y.p.index);
        const best = ok[0];
        if(best){
          const m = best.ii.extmetadata;
          const pic = {src:best.ii.thumburl||best.ii.url, page:best.ii.descriptionurl, lic:m.LicenseShortName.value,
                       by: plain((m.Artist||{}).value).slice(0,40) || 'Wikimedia Commons'};
          s.img = pic.src; s.pic = pic; Store.set(key, pic); changed = true;
        }
      }catch(e){}
    }));
    if(changed || GALATA.some(s=>s.img)) App.refresh();
  }

  /* ---------- Rehber durak fotoğrafları: Vikipedi maddesinin ana görseli, Commons lisansı denetlenir ---------- */
  async function loadCuratedPics(){
    const need = stops.filter(s=>s.wp && !s.img);
    need.forEach(s=>{ const h = Store.get('pic5-'+s.id, null); if(h){ s.img=h.src; s.pic=h; } });
    const todo = need.filter(s=>!s.img); if(!todo.length) return;
    try{
      const j = await (await fetch('https://tr.wikipedia.org/w/api.php?' + new URLSearchParams({action:'query', format:'json', formatversion:'2', origin:'*', redirects:1,
        titles:todo.map(s=>s.wp).join('|'), prop:'pageimages', piprop:'thumbnail|name', pithumbsize:900}))).json();
      const q = j.query||{}, alias = {};
      (q.normalized||[]).concat(q.redirects||[]).forEach(x=>alias[x.from]=x.to);
      const fin = t => { let k=t, n=0; while(alias[k] && n++<3) k=alias[k]; return k; };
      const byTitle = {}; (q.pages||[]).forEach(p=>byTitle[p.title]=p);
      const nmz = n => String(n||'').replace(/^File:/,'').replace(/_/g,' ');
      const names = [...new Set((q.pages||[]).map(p=>p.pageimage).filter(Boolean))];
      if(!names.length) return;
      const c = await (await fetch('https://commons.wikimedia.org/w/api.php?' + new URLSearchParams({action:'query', format:'json', formatversion:'2', origin:'*',
        titles:names.map(n=>'File:'+nmz(n)).join('|'), prop:'imageinfo', iiprop:'url|extmetadata'}))).json();
      const ok = {};
      ((c.query||{}).pages||[]).forEach(p=>{
        const ii=(p.imageinfo||[])[0]; if(!ii) return; const m=ii.extmetadata||{}, lic=(m.LicenseShortName||{}).value||'';
        if((m.NonFree||{}).value==='true' || /NC|ND/i.test(lic.replace(/CC BY-SA/i,'')) || !LIC_OK.test(lic)) return;
        ok[nmz(p.title)] = {page:ii.descriptionurl, lic, by:plain((m.Artist||{}).value).slice(0,40)||'Wikimedia Commons'};
      });
      let changed = false;
      todo.forEach(s=>{
        const p = byTitle[fin(s.wp)]; if(!p || !p.thumbnail) return;
        const inf = ok[nmz(p.pageimage)]; if(!inf) return;
        const pic = {src:p.thumbnail.source, ...inf}; s.img = pic.src; s.pic = pic; Store.set('pic5-'+s.id, pic); changed = true;
      });
      if(changed) App.refresh();
    }catch(e){}
  }

  /* ---------- Bağlantılar ---------- */
  function init(){
    if(!GEP.nearWeb){ $('search').hidden = true; $('note').hidden = true; }
    loadGalataPics();
    $('locate').onclick = locate;
    $('camBtn').onclick = openCamera;
    $('search').onsubmit = async e => {
      e.preventDefault(); const q = $('q').value.trim(); if(!q) return; $('q').blur();
      try{
        const j = await wiki({action:'query', generator:'search', gsrsearch:q, gsrlimit:6, prop:'coordinates', colimit:6});
        const hit = (j.query?.pages||[]).filter(p=>p.coordinates&&p.coordinates.length).sort((a,b)=>a.index-b.index)[0];
        if(!hit) return toast(T().notFound);
        loadNear(hit.coordinates[0].lat, hit.coordinates[0].lon, hit.title.replace(/\s*\(.*\)$/,''));
      }catch(err){ toast(T().netErr); }
    };
    $('sample').onclick = () => {
      Voice.stop();
      if(mode==='galata' && pos){ loadNear(pos.lat, pos.lng); }
      else { useGalata(); manual=true; storyOpen=false; App.refresh(); window.scrollTo({top:0, behavior:'smooth'}); }
    };
    $('mapMe').onclick = () => { if(pos && map) map.easeTo({center:[pos.lng,pos.lat], zoom:16, duration:500}); };
    $('mapFull').onclick = () => { const on = !document.body.classList.contains('mapfull'); if(!on) stopTour(); setFull(on); };
    $('mapFit').onclick = () => { stopTour(); hidePop(); map.easeTo({pitch:0, bearing:0, duration:calm()?0:500}); needFit = true; setTimeout(drawMap, calm()?0:520); };
    $('mapTour').onclick = () => playTour();
    $('mapLoc').onclick = () => { if(pos && map) map.easeTo({center:[pos.lng,pos.lat], zoom:16, duration:500}); else locate(); };
    document.addEventListener('keydown', e => { if(e.key==='Escape' && document.body.classList.contains('mapfull')) setFull(false); });
    $('guideBtn').onclick = () => {
      guide = !guide; const tr = lang==='tr';
      if(guide){ if('speechSynthesis' in window){ const z = new SpeechSynthesisUtterance(tr?'Rehber açık.':'Guide on.'); z.lang = tr?'tr-TR':'en-US'; speechSynthesis.speak(z); }
        toast(tr?'Gitmeden sıradaki durağı, varınca tamamını anlatırım. Ekranı açık tut.':'I will preview the next stop, then tell the full story when you arrive. Keep the screen on.', 4500);
        const n = nextStop(null); if(n){ loadFacts(n); setTimeout(()=>{ if(guide) Voice.speak('pre-'+n.id, previewText(n)); }, 1800); } }
      else Voice.stop();
      App.refresh(); };
    $('saveRoute').onclick = () => {
      Journal.saveRoute({key:routeKey()+'-'+lang, place:placeName, center:center||{lat:GALATA[0].lat,lng:GALATA[0].lng},
                         stops, far, lang, mode});
      // fotoğrafları da önbelleğe al (internetsiz açılsın)
      if('caches' in window) caches.open('gepgep-img').then(c=>all().forEach(s=>s.img && c.add(new Request(s.img,{mode:'no-cors'})).catch(()=>{})));
      toast(T().savedToast, 2600); App.refresh();
    };
    $('resetRoute').onclick = () => { setVisited(new Set()); manual=false; selected=autoPick(); toast(T().resetToast); App.refresh(); };
  }

  function firstSentence(t){ const m = String(t||'').match(/^(.{20,160}?[.!?])\s/); return m ? m[1] : String(t||'').slice(0,140); }
  function share(id){
    const u = T();
    if(id==='route'){
      const cover = stops.find(x=>x.img)?.img || '';
      Share.go({text:u.shRoute(placeName, stops.length), fileName:'gepgep-rota.png',
        cardOpts:{eyebrow:u.cardRoute, title:placeName, badge:u.doneBadge(stops.length, stops.length),
                  line:stops.map(x=>txt(x).ad).join(' · '), img:cover}});
      return;
    }
    const s = all().find(x=>x.id===selected) || stops[0], t = txt(s);
    Share.go({text:u.shStop(t.ad, placeName),
      cardOpts:{eyebrow:`${u.cardStop} · ${placeName}`, title:t.ad, line:t.kisa || firstSentence(t.metin), img:s.img,
                badge: visited().has(s.id) ? '✓ '+u.visitedTag : ''}});
  }

  function play(id){
    const s = all().find(x=>x.id===id); if(!s) return;
    Voice.toggle(id, guideText(s));
  }

  function langChanged(){
    if(mode==='near' && center) loadNear(center.lat, center.lng);
  }

  return { init, locate, render, play, share, langChanged, openSaved, style: darkStyle, enter(){ setTimeout(()=>map && map.resize(), 50); },
           get pos(){ return pos; }, toggleVisited };
})();
App.register('gezi', Gezi);
