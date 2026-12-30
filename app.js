import {firebaseConfig} from "./firebase-config.js";
import {initializeApp,getApps} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {getAuth,signInWithEmailAndPassword,onAuthStateChanged,signOut,sendPasswordResetEmail,createUserWithEmailAndPassword} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,collection,doc,getDoc,setDoc,updateDoc,deleteDoc,onSnapshot,query,where} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const app=initializeApp(firebaseConfig),auth=getAuth(app);
const db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})});
const $=s=>document.querySelector(s);
const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const N=v=>Number(v)||0,fmt=v=>N(v).toLocaleString('fr-FR')+' HTG',PEN=50;
const rid=()=>'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
let me=null,clients=[],agents=[],view={n:'list'},q='',tab='clients',unsub=[],loginMsg='';
const admin=()=>me&&me.role==='admin';
const viewer=()=>me&&me.role==='viewer';          // lecture seule : voit tout, ne modifie rien
const seeAll=()=>admin()||viewer();
const staff=()=>agents.filter(a=>a.role!=='viewer');

function calc(c){const p=c.payments||[];const paid=p.reduce((s,x)=>s+N(x.montant),0);const pen=p.filter(x=>x.retard).length*PEN;const due=N(c.totalRemb)+pen;return{paid,pen,due,solde:Math.max(0,due-paid)}}
const agentName=id=>{const a=agents.find(x=>x.id===id);return a?a.name:(id?'Collaborateur inconnu':'Non assigné')};
// Une teinte différente par client, selon l'ordre de création (angle d'or : les couleurs voisines restent bien distinctes)
function colors(){const m={};clients.slice().sort((a,b)=>N(a.createdAt)-N(b.createdAt)||(a.id<b.id?-1:1)).forEach((c,i)=>m[c.id]='hsl('+(i*137.508%360).toFixed(2)+' 68% '+[45,58,36][i%3]+'%)');return m}
const pct=k=>k.due>0?Math.min(100,Math.floor(k.paid/k.due*100)):0;
const bar=(k,col)=>'<div class="pg"><div class="pgt" role="progressbar" aria-label="Remboursé" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+pct(k)+'"><i style="width:'+pct(k)+'%;background:'+col+'"></i></div><span>'+pct(k)+' %</span></div>';
const today=()=>{const d=new Date();return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,10)}; // date locale, pas UTC
const opened=new Set();
function perAgent(){
  const g=staff().map(a=>({id:a.id,n:a.name,off:a.active===false,l:clients.filter(c=>c.agentId===a.id)}));
  const none=clients.filter(c=>!c.agentId),unk=clients.filter(c=>c.agentId&&!staff().some(a=>a.id===c.agentId));
  g.sort((a,b)=>b.l.length-a.l.length||a.n.localeCompare(b.n));
  if(unk.length)g.push({id:'?',n:'Collaborateur inconnu',l:unk});if(none.length)g.push({id:'-',n:'Non assigné',l:none});
  return '<div class="card" id="pa-card"><h2>Clients par collaborateur</h2><p class="mut" style="margin:0 0 10px">Touchez un nom pour voir ses clients.</p>'+g.map(x=>'<details class="pa" data-g="'+esc(x.id)+'"'+(opened.has(x.id)?' open':'')+'><summary><b>'+esc(x.n)+'</b>'+(x.off?' <span class="tag late">Désactivé</span>':'')+'<span class="tag">'+x.l.length+' client'+(x.l.length>1?'s':'')+'</span><small>Reste '+fmt(x.l.reduce((s,c)=>s+calc(c).solde,0))+'</small></summary>'+(x.l.length?'<ul>'+x.l.slice().sort((a,b)=>(a.nom||'').localeCompare(b.nom||'')).map(c=>'<li><button class="lk" data-cl="'+esc(c.id)+'">'+esc(c.nom)+'</button><span>'+fmt(calc(c).solde)+'</span></li>').join('')+'</ul>':'<p class="mut">Aucun client.</p>')+'</details>').join('')+'<p style="margin:10px 0 0"><b>Total : '+clients.length+' client'+(clients.length>1?'s':'')+'</b></p></div>';
}
function two(b,fn){if(b.dataset.arm){fn()}else{b.dataset.arm=1;b.textContent='Confirmer ?';setTimeout(()=>{if(b.isConnected){delete b.dataset.arm;b.textContent=b.dataset.lbl||'Retirer'}},3500)}}
const fail=e=>{const x=$('#fe')||$('#pe');if(x)x.textContent='Refusé : '+(e.code||e.message)};

/* ---------- Connexion ---------- */
onAuthStateChanged(auth,async u=>{
  unsub.forEach(f=>f());unsub=[];clients=[];agents=[];me=null;view={n:'list'};
  $('#out').hidden=!u;$('#who').textContent='';
  if(!u){login();return}
  try{
    const s=await getDoc(doc(db,'users',u.uid));
    if(!s.exists()||s.data().active===false){loginMsg='Compte non autorisé ou désactivé. Contactez l’administrateur.';await signOut(auth);return}
    me={uid:u.uid,...s.data()};start();
  }catch(e){loginMsg='Erreur : '+(e.code||e.message);await signOut(auth)}
});
$('#out').onclick=()=>signOut(auth);
function login(){
  $('#app').innerHTML='<div class="card login"><img alt="" src="logo.jpg"><h2>Connexion</h2><input id="em" type="email" placeholder="Adresse e-mail" autocomplete="username"><input id="pw" type="password" placeholder="Mot de passe" autocomplete="current-password"><p id="le" class="err">'+esc(loginMsg)+'</p><button id="lg" style="width:100%">Se connecter</button><p><a href="#" id="fp" class="mut">Mot de passe oublié ?</a></p></div>';
  loginMsg='';
  const go=async()=>{$('#le').textContent='';try{await signInWithEmailAndPassword(auth,$('#em').value.trim(),$('#pw').value)}catch(e){$('#le').textContent='E-mail ou mot de passe incorrect.'}};
  $('#lg').onclick=go;$('#pw').onkeydown=e=>{if(e.key==='Enter')go()};
  $('#fp').onclick=async e=>{e.preventDefault();const m=$('#em').value.trim();if(!m){$('#le').textContent='Entrez votre e-mail ci-dessus.';return}
    try{await sendPasswordResetEmail(auth,m);$('#le').className='ok';$('#le').textContent='E-mail de réinitialisation envoyé.'}catch(x){$('#le').textContent='Impossible d’envoyer l’e-mail.'}};
}
function start(){
  $('#who').innerHTML=esc(me.name)+' <span class="tag">'+(admin()?'Admin':viewer()?'Lecture seule':'Collaborateur')+'</span>';
  const cq=seeAll()?collection(db,'clients'):query(collection(db,'clients'),where('agentId','==',me.uid));
  unsub.push(onSnapshot(cq,s=>{clients=s.docs.map(d=>({id:d.id,...d.data()}));soft()},e=>{$('#app').innerHTML='<div class="card c err">Lecture refusée : '+esc(e.code)+'</div>'}));
  if(seeAll())unsub.push(onSnapshot(query(collection(db,'users'),where('role','in',['agent','viewer'])),s=>{agents=s.docs.map(d=>({id:d.id,...d.data()}));soft()}));
  else agents=[{id:me.uid,name:me.name}];
  render();
}
function soft(){const a=document.activeElement;if(!me||view.n==='form'||(a&&a.tagName==='INPUT'&&view.n!=='list'))return;if(view.n==='detail'&&!clients.find(c=>c.id===view.id))view={n:'list'};render()}
function go(v){view=v;render();window.scrollTo(0,0)}
function render(){if(!me)return;view.n==='form'?form():view.n==='detail'?detail():list()}

/* ---------- Liste / tableau de bord ---------- */
function list(){
  if(seeAll()&&tab==='agents')return agentsPage();
  const f=clients.filter(c=>((c.nom||'')+' '+(c.tel||'')+' '+(c.cin||'')).toLowerCase().includes(q.toLowerCase())).sort((a,b)=>(a.nom||'').localeCompare(b.nom||''));
  const all=clients.map(c=>calc(c));
  let h=tabs();
  h+='<div class="grid" style="margin-bottom:14px"><div class="stat"><span>Clients</span><b>'+clients.length+'</b></div><div class="stat"><span>Total prêté</span><b>'+fmt(clients.reduce((s,c)=>s+N(c.montant),0))+'</b></div><div class="stat"><span>Total remboursé</span><b>'+fmt(all.reduce((s,k)=>s+k.paid,0))+'</b></div><div class="stat"><span>Reste à percevoir</span><b>'+fmt(all.reduce((s,k)=>s+k.solde,0))+'</b></div></div>';
  if(seeAll())h+=perAgent();
  const col=colors();
  h+='<div class="row" style="margin-bottom:12px"><div class="f"><input id="q" placeholder="Rechercher (nom, téléphone, CIN)…" value="'+esc(q)+'"></div>'+(viewer()?'':'<button class="g" id="nw">+ Nouveau client</button>')+'</div>';
  if(!f.length)h+='<div class="card c mut">'+(clients.length?'Aucun résultat.':'Aucun client pour le moment.')+'</div>';
  f.forEach(c=>{const k=calc(c),done=k.due>0&&k.solde===0;h+='<div class="cl" data-id="'+esc(c.id)+'"><div><b>'+esc(c.nom)+'</b><br><small>'+esc(c.tel||'—')+(seeAll()?' · '+esc(agentName(c.agentId)):'')+'</small></div><div style="text-align:right"><b>'+fmt(k.solde)+'</b><br><span class="tag '+(done?'ok':'')+'">'+(done?'Soldé':'En cours')+'</span></div>'+bar(k,col[c.id])+'</div>'});
  $('#app').innerHTML=h;bindTabs();
  document.querySelectorAll('.cl[data-id]').forEach(e=>e.onclick=()=>go({n:'detail',id:e.dataset.id}));
  document.querySelectorAll('.pa').forEach(e=>e.ontoggle=()=>opened[e.open?'add':'delete'](e.dataset.g));
  document.querySelectorAll('[data-cl]').forEach(e=>e.onclick=()=>go({n:'detail',id:e.dataset.cl}));
  if(!viewer())$('#nw').onclick=()=>go({n:'form',id:null});
  const qi=$('#q');qi.oninput=()=>{q=qi.value;const p=qi.selectionStart;list();const n=$('#q');n.focus();n.setSelectionRange(p,p)};
}
const tabs=()=>seeAll()?'<div class="tabs row" style="margin-bottom:12px"><button class="'+(tab==='clients'?'on':'')+'" data-t="clients">Clients</button><button class="'+(tab==='agents'?'on':'')+'" data-t="agents">Collaborateurs ('+staff().length+')</button></div>':'';
const bindTabs=()=>document.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{tab=b.dataset.t;render()});

/* ---------- Gestion des agents (admin) ---------- */
let sec;
function agentsPage(){
  const ro=viewer();
  let h=tabs()+(ro?'':'<div class="card"><h2>Ajouter un compte</h2><div class="grid"><div><label>Nom complet</label><input id="an"></div><div><label>E-mail</label><input id="ae" type="email"></div><div><label>Mot de passe provisoire (6+ caractères)</label><input id="ap" type="text"></div><div><label>Type d’accès</label><select id="at"><option value="agent">Collaborateur (gère ses clients)</option><option value="viewer">Lecture seule (voit tout, ne modifie rien)</option></select></div></div><p id="ar" class="err"></p><button class="g" id="ab">Créer le compte</button></div>')+'<div class="card"><h2>Collaborateurs</h2>';
  if(!staff().length)h+='<p class="mut">Aucun collaborateur.</p>';
  const line=a=>{const n=clients.filter(c=>c.agentId===a.id).length;return '<div class="cl" style="cursor:default"><div><b>'+esc(a.name)+'</b> '+(a.active===false?'<span class="tag late">Désactivé</span>':'')+'<br><small>'+esc(a.email)+(a.role==='viewer'?' · Lecture seule':' · '+n+' client(s)')+'</small></div>'+(ro?'':'<div class="row"><button class="s o" data-rp="'+esc(a.id)+'">Mot de passe</button><button class="s '+(a.active===false?'g':'d')+'" data-ac="'+esc(a.id)+'">'+(a.active===false?'Activer':'Désactiver')+'</button></div>')+'</div>'};
  h+=staff().map(line).join('');
  const vs=agents.filter(a=>a.role==='viewer');
  if(vs.length)h+='</div><div class="card"><h2>Accès en lecture seule</h2>'+vs.map(line).join('');
  $('#app').innerHTML=h+'</div>';bindTabs();
  if(ro)return;
  $('#ab').onclick=async()=>{const n=$('#an').value.trim(),m=$('#ae').value.trim(),p=$('#ap').value,role=$('#at').value,r=$('#ar');r.className='err';r.textContent='';
    if(n.length<2||!m||p.length<6){r.textContent='Nom, e-mail et mot de passe (6+) requis.';return}
    try{sec=sec||getApps().find(x=>x.name==='sec')||initializeApp(firebaseConfig,'sec');const sa=getAuth(sec);
      const cr=await createUserWithEmailAndPassword(sa,m,p);await signOut(sa);
      await setDoc(doc(db,'users',cr.user.uid),{name:n,email:m,role,active:true,createdAt:Date.now()});
      r.className='ok';r.textContent=(role==='viewer'?'Accès en lecture seule créé.':'Collaborateur créé.')+' Donnez-lui son e-mail et son mot de passe provisoire.';
    }catch(e){r.textContent='Échec : '+(e.code||e.message)}};
  document.querySelectorAll('[data-ac]').forEach(b=>b.onclick=()=>{const a=agents.find(x=>x.id===b.dataset.ac);updateDoc(doc(db,'users',a.id),{active:a.active===false})});
  document.querySelectorAll('[data-rp]').forEach(b=>b.onclick=async()=>{const a=agents.find(x=>x.id===b.dataset.rp);try{await sendPasswordResetEmail(auth,a.email);b.textContent='E-mail envoyé'}catch(e){b.textContent='Échec'}});
}

/* ---------- Formulaire client ---------- */
const FIELDS=[['Emprunteur',[['nom','Nom et prénom'],['tel','Téléphone'],['adresse','Adresse'],['cin','CIN / NIF'],['activite','Activité / profession'],['lieu','Lieu de l’activité']]],['Avaliseur',[['avNom','Nom'],['avTel','Téléphone']]]];
function form(){
  if(viewer()){go({n:'list'});return}
  const c=view.id?clients.find(x=>x.id===view.id):{};
  const inp=(k,l,t)=>'<div><label>'+l+'</label><input data-k="'+k+'" type="'+(t||'text')+'" value="'+esc(c[k])+'"></div>';
  let h='<div class="card"><h2>'+(view.id?'Modifier le client':'Nouveau client')+'</h2>';
  FIELDS.forEach(([t,fs])=>{h+='<h3>'+t+'</h3><div class="grid">'+fs.map(([k,l])=>inp(k,l)).join('')+'</div>'});
  h+='<h3>Conditions du microcrédit</h3><div class="grid">'+inp('montant','Montant prêté (HTG)','number')+inp('dateDec','Date de décaissement','date')+inp('totalRemb','Total à rembourser (HTG)','number')+inp('parVers','Montant par versement (HTG)','number')+inp('nbVers','Nombre de versements','number')+'<div><label>Fréquence</label><select data-k="freq"><option value="samedi"'+(c.freq!=='mois'?' selected':'')+'>Chaque samedi</option><option value="mois"'+(c.freq==='mois'?' selected':'')+'>Chaque mois</option></select></div>';
  if(admin())h+='<div><label>Collaborateur responsable</label><select data-k="agentId"><option value="">— Non assigné —</option>'+staff().map(a=>'<option value="'+esc(a.id)+'"'+(c.agentId===a.id?' selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select></div>';
  h+='</div><p id="fe" class="err"></p><div class="row"><button id="sv" class="g">Enregistrer</button><button id="cx" class="o">Annuler</button></div></div>';
  $('#app').innerHTML=h;
  $('#cx').onclick=()=>go(view.id?{n:'detail',id:view.id}:{n:'list'});
  $('#sv').onclick=()=>{
    const d={};document.querySelectorAll('[data-k]').forEach(e=>d[e.dataset.k]=e.value.trim());
    if(!d.nom){$('#fe').textContent='Le nom du client est obligatoire.';return}
    ['montant','totalRemb','parVers','nbVers'].forEach(k=>d[k]=N(d[k]));
    const id=view.id||rid(),base=view.id?c:{payments:[],createdAt:Date.now()};
    const rec={...base,...d,agentId:admin()?(d.agentId||''):me.uid,updatedAt:Date.now(),updatedBy:me.name};delete rec.id;
    setDoc(doc(db,'clients',id),rec).catch(fail);
    go({n:'detail',id});
  };
}

/* ---------- Fiche client + versements ---------- */
function detail(){
  const c=clients.find(x=>x.id===view.id);if(!c){go({n:'list'});return}
  const k=calc(c),p=(c.payments||[]).slice().sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  const info=(l,v)=>'<div><label>'+l+'</label><div>'+esc(v||'—')+'</div></div>';
  let h='<div class="row" style="margin-bottom:10px"><button class="o" id="bk">← Retour</button><div class="f"></div>'+(viewer()?'':'<button id="ed">Modifier les infos</button>')+(admin()?'<button class="d" id="dl" data-lbl="Supprimer">Supprimer</button>':'')+'</div>';
  h+='<div class="card"><h2>'+esc(c.nom)+'</h2>'+bar(k,colors()[c.id])+'<div class="grid">'+info('Téléphone',c.tel)+info('Adresse',c.adresse)+info('CIN / NIF',c.cin)+info('Activité',c.activite)+info('Lieu de l’activité',c.lieu)+info('Avaliseur',c.avNom)+info('Tél. avaliseur',c.avTel)+(seeAll()?info('Collaborateur',agentName(c.agentId)):'')+'</div></div>';
  h+='<div class="grid" style="margin-bottom:14px"><div class="stat"><span>Montant prêté</span><b>'+fmt(c.montant)+'</b></div><div class="stat"><span>Total à rembourser</span><b>'+fmt(c.totalRemb)+'</b></div><div class="stat"><span>Versement ('+(c.freq==='mois'?'mensuel':'chaque samedi')+')</span><b>'+fmt(c.parVers)+'</b></div><div class="stat"><span>Décaissement</span><b>'+esc(c.dateDec||'—')+'</b></div><div class="stat"><span>Déjà versé</span><b>'+fmt(k.paid)+'</b></div><div class="stat"><span>Pénalités</span><b>'+fmt(k.pen)+'</b></div><div class="stat"><span>Solde restant</span><b style="color:var(--pri)">'+fmt(k.solde)+'</b></div><div class="stat"><span>Versements</span><b>'+p.length+' / '+N(c.nbVers)+'</b></div></div>';
  h+='<div class="card"><div class="row" style="justify-content:space-between"><h2>Suivi des versements</h2><div><label>Papier thermique</label><select id="rw"><option value="58">58 mm</option><option value="80">80 mm</option></select></div></div>'+(viewer()?'':'<div class="row"><div class="f"><label>Date</label><input type="date" id="pd" value="'+today()+'"></div><div class="f"><label>Montant versé (HTG)</label><input type="number" id="pm" value="'+N(c.parVers)+'"></div><div class="f"><label>Retard &gt; 1 jour (+'+PEN+' HTG)</label><select id="pr"><option value="0">Non</option><option value="1">Oui</option></select></div><button class="o" id="pa" style="align-self:flex-end">Ajouter</button><button class="g" id="pp" style="align-self:flex-end">Ajouter + reçu</button></div>')+'<p id="pe" class="err"></p>';
  if(!p.length)h+='<p class="mut">Aucun versement enregistré.</p>';
  else{let run=N(c.totalRemb);h+='<div class="tw"><table><tr><th>N°</th><th>Date</th><th>Versé</th><th>Retard</th><th>Solde restant</th><th></th></tr>';
    p.forEach((x,i)=>{run+=(x.retard?PEN:0)-N(x.montant);h+='<tr><td>'+(i+1)+'</td><td>'+esc(x.date)+'</td><td>'+fmt(x.montant)+'</td><td>'+(x.retard?'<span class="tag late">+'+PEN+'</span>':'')+'</td><td>'+fmt(Math.max(0,run))+'</td><td style="white-space:nowrap"><button class="s o" data-rc="'+esc(x.id)+'">Reçu</button>'+(viewer()?'':' <button class="s d" data-dp="'+esc(x.id)+'" data-lbl="Suppr.">Suppr.</button>')+'</td></tr>'});
    h+='</table></div>'}
  h+='</div>';
  if(c.updatedBy)h+='<p class="mut" style="font-size:12px">Dernière modification par '+esc(c.updatedBy)+' le '+new Date(c.updatedAt).toLocaleDateString('fr-FR')+'</p>';
  $('#app').innerHTML=h;
  $('#bk').onclick=()=>go({n:'list'});if(!viewer())$('#ed').onclick=()=>go({n:'form',id:c.id});
  const dl=$('#dl');if(dl)dl.onclick=()=>two(dl,()=>{deleteDoc(doc(db,'clients',c.id)).catch(fail);go({n:'list'})});
  const save=pay=>{if(viewer())return;c.payments=pay;updateDoc(doc(db,'clients',c.id),{payments:pay,updatedAt:Date.now(),updatedBy:me.name}).catch(fail);render()};
  const add=pr=>{const m=N($('#pm').value),d=$('#pd').value;if(!d||m<=0){$('#pe').textContent='Date et montant requis.';return}
    const id=rid();save([...(c.payments||[]),{id,date:d,montant:m,retard:$('#pr').value==='1'}]);if(pr)receipt(c,id)};
  if(!viewer()){$('#pa').onclick=()=>add(false);$('#pp').onclick=()=>add(true)}
  const rw=$('#rw');try{rw.value=localStorage.getItem('rw')||'58'}catch(e){}rw.onchange=()=>{try{localStorage.setItem('rw',rw.value)}catch(e){}};
  document.querySelectorAll('[data-rc]').forEach(b=>b.onclick=()=>receipt(c,b.dataset.rc));
  document.querySelectorAll('[data-dp]').forEach(b=>b.onclick=()=>two(b,()=>save((c.payments||[]).filter(x=>x.id!==b.dataset.dp))));
}

/* ---------- Reçu pour imprimante thermique ---------- */
function receipt(c,pid){
  const p=(c.payments||[]).slice().sort((a,b)=>(a.date||'').localeCompare(b.date||''));
  const i=p.findIndex(x=>x.id===pid);if(i<0)return;
  const x=p[i],part=p.slice(0,i+1),paid=part.reduce((t,y)=>t+N(y.montant),0),pen=part.filter(y=>y.retard).length*PEN;
  const solde=Math.max(0,N(c.totalRemb)+pen-paid);
  let w='58';try{w=localStorage.getItem('rw')||'58'}catch(e){}
  const r=(l,v)=>'<div class="r"><span>'+l+'</span><b>'+esc(v)+'</b></div>';
  const d=x.date?new Date(x.date+'T00:00').toLocaleDateString('fr-FR'):'';
  let el=$('#rcpt');if(!el){el=document.createElement('div');el.id='rcpt';document.body.appendChild(el)}
  let pg=$('#pg');if(!pg){pg=document.createElement('style');pg.id='pg';document.head.appendChild(pg)}
  pg.textContent='@media print{@page{size:'+w+'mm auto;margin:0}}';
  el.style.width=(w==='80'?'72':'52')+'mm';
  el.innerHTML='<div class="ct"><h4>BUILDING</h4>Future Together<br>Tél. +509 3169 1478<br>5617 8090</div><hr><div class="ct"><b>REÇU DE VERSEMENT</b></div><hr>'
   +r('Client',c.nom)+r('Tél.',c.tel||'—')+r('Collab.',viewer()?agentName(c.agentId):me.name)+'<hr>'
   +r('Montant prêté',fmt(c.montant))+r('Total à rembourser',fmt(c.totalRemb))+'<hr>'
   +r('Versement N°',i+1+' / '+(N(c.nbVers)||'—'))+r('Date',d)+r('Montant versé',fmt(x.montant))
   +(x.retard?r('Pénalité retard','+'+fmt(PEN)):'')+'<hr>'
   +r('Total versé',fmt(paid))+(pen?r('Pénalités cumulées',fmt(pen)):'')+'<div class="r big"><span>SOLDE RESTANT</span><b>'+esc(fmt(solde))+'</b></div><hr>'
   +'<div class="ct">'+(solde===0?'<b>PRÊT ENTIÈREMENT REMBOURSÉ</b><br>':'')+'Merci de votre confiance<br><small>Imprimé le '+new Date().toLocaleString('fr-FR')+'</small></div><br><br>';
  setTimeout(()=>window.print(),100);
}
