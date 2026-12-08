import{login,signup,logout,getUser,handleAuthCallback,onAuthChange,AUTH_EVENTS,requestPasswordRecovery,updateUser,acceptInvite,refreshSession,AuthError,MissingIdentityError}from"@netlify/identity";

const PERICIAS=["Acrobacia","Arcos","Armas corpo a corpo","Armas de fogo","Arremesso","Artes","Atletismo","Carisma","Cavalgar","Ciências","Cozinhar","Determinação","Diplomacia","Dirigir Aéreos","Dirigir Aquáticos","Dirigir Automóveis","Dirigir Flutuantes","Erudição","Esquiva","Furtividade","Intimidação","Intuição","Investigação","Lábia","Lâminas","Luta","Medicina","Natação","Percepção","Poder","Prestidigitação","Sincronicidade","Sobrevivência","Tecnologia"];
const ATRIBUTOS=[["fis","Físico"],["rac","Raciocínio"],["pre","Presença"],["agi","Agilidade"],["vit","Vitalidade"]];
const ROTULOS={nome:"Nome",idade:"Idade",elemento:"Elemento",nivel:"Nível",pv:"Vida atual",pvMax:"Vida máxima",san:"Sanidade atual",sanMax:"Sanidade máxima",pi:"Inspiração atual",piMax:"Inspiração máxima",cor:"Corpo",def:"Defesa",ref:"Reflexo",racional:"Racional %",mov:"Movimentação",invAt:"Inventário atual",invMax:"Inventário máximo",ute:"Utensílios",armas:"Armas",itens:"Inventário",pessoais:"Habilidades pessoais",divinas:"Habilidades divinas",notas:"Anotações",retrato:"Retrato"};
ATRIBUTOS.forEach(([k,n])=>ROTULOS["a_"+k]=n);
PERICIAS.forEach((n,i)=>ROTULOS["p"+i]=n);

const $=s=>document.querySelector(s);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const corOk=c=>/^#[0-9a-f]{6}$/i.test(c)?c:"#d9a552";
const num=v=>Number.isFinite(+v)?+v:0;
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

let api,user=null,fichas=[],elementos=[],tela="lista",atual=null,aba="armas",historico=[],paraFicha=[],globais=[];
let pendente={},antes={},timer=null,rolagens=[];

/* ---------- Armazenamento: Netlify (Identity + Database) ---------- */
function apiNetlify(){
  let aoMudar=()=>{},eu=null,carregado=false;
  const cbFichas=new Set(),cbElem=new Set();
  let vf="",ve="",geracao=0,timerPoll=null;

  async function pedir(caminho,opcoes={},repetida=false){
    const r=await fetch("/api"+caminho,{...opcoes,credentials:"same-origin",keepalive:!!opcoes.body&&opcoes.body.length<60000,
      headers:opcoes.body?{"Content-Type":"application/json"}:{}});
    if(r.status===401&&!repetida){try{await refreshSession()}catch{}return pedir(caminho,opcoes,true)}
    const j=await r.json().catch(()=>({}));
    if(!r.ok){const e=Error(j.erro||`Falha de conexão (${r.status}).`);e.status=r.status;throw e}
    return j;
  }
  const json=(method,corpo)=>({method,body:JSON.stringify(corpo)});

  // Atualização automática: pergunta ao servidor se algo mudou a cada poucos segundos.
  const agendar=ms=>{clearTimeout(timerPoll);timerPoll=setTimeout(atualizar,ms)};
  async function atualizar(){
    clearTimeout(timerPoll);
    if(!eu||(!cbFichas.size&&!cbElem.size))return;
    const g=geracao;
    try{
      const j=await pedir(`/estado?vf=${encodeURIComponent(vf)}&ve=${encodeURIComponent(ve)}`);
      if(g!==geracao)return agendar(400); // houve uma gravação no meio: descarta a resposta antiga
      if(j.fichas){vf=j.vf;cbFichas.forEach(cb=>cb(j.fichas))}
      if(j.elementos){ve=j.ve;cbElem.forEach(cb=>cb(j.elementos))}
    }catch(e){if(e.status===401)return sessaoPerdida()}
    agendar(document.hidden?20000:4000);
  }
  document.addEventListener("visibilitychange",()=>{if(!document.hidden&&eu)agendar(0)});
  async function gravando(fn){geracao++;try{return await fn()}finally{geracao++;agendar(0)}}
  const assinar=(lista,cb)=>{lista.add(cb);vf="";ve="";agendar(0);return()=>lista.delete(cb)};

  async function carregarEu(){
    let novo=null;
    try{novo=await pedir("/eu")}catch(e){if(e.status!==401)aviso(e.message)}
    if(carregado&&novo?.uid===eu?.uid&&novo?.mestre===eu?.mestre)return;
    carregado=true;eu=novo;vf="";ve="";aoMudar(eu);
  }
  function sessaoPerdida(){if(!eu)return;eu=null;aviso("Sua sessão expirou. Entre de novo.");aoMudar(null)}

  return{trocaSenha:null,
    iniciar(cb){
      aoMudar=cb;
      onAuthChange(ev=>{
        if(ev===AUTH_EVENTS.LOGIN)carregarEu();
        else if(ev===AUTH_EVENTS.LOGOUT){eu=null;carregado=true;aoMudar(null)}
      });
      (async()=>{
        let r=null;
        try{r=await handleAuthCallback()}catch(e){aviso(explicar(e))}
        if(r?.type==="recovery"||r?.type==="invite"){this.trocaSenha={tipo:r.type,token:r.token};carregado=true;return aoMudar(null)}
        if(r?.type==="confirmation")aviso("E-mail confirmado. Boas-vindas ao arquivo!");
        if(await getUser())await carregarEu();else{carregado=true;aoMudar(null)}
      })();
    },
    async entrar(e,s){await login(e,s);await carregarEu()},
    async cadastrar(n,e,s,m){
      const u=await signup(e,s,m?{full_name:n,mestre:true}:{full_name:n});
      if(u.emailVerified){await carregarEu();return""}
      return"Conta criada! Enviamos um link de confirmação para o seu e-mail. Clique nele para entrar.";
    },
    recuperar:e=>requestPasswordRecovery(e),
    async definirSenha(nome,senha){
      const t=this.trocaSenha;
      if(t?.tipo==="invite"){await acceptInvite(t.token,senha);if(nome)await updateUser({data:{full_name:nome}})}
      else await updateUser({password:senha});
      this.trocaSenha=null;carregado=false;await carregarEu();
    },
    async sair(){try{await logout()}finally{eu=null;aoMudar(null)}},
    fichas:(u,cb)=>assinar(cbFichas,cb),
    elementos:cb=>assinar(cbElem,cb),
    historico(id,cb){
      let vivo=true,t;
      const buscar=async()=>{try{const h=await pedir(`/fichas/${encodeURIComponent(id)}/historico`);if(vivo)cb(h)}catch{}if(vivo)t=setTimeout(buscar,8000)};
      buscar();return()=>{vivo=false;clearTimeout(t)};
    },
    criar:f=>gravando(async()=>(await pedir("/fichas",json("POST",{d:f.d}))).id).then(async id=>{await atualizar();return id}),
    salvar:(id,campos,reg)=>gravando(()=>pedir(`/fichas/${encodeURIComponent(id)}`,json("PATCH",{campos,mudancas:reg.mudancas}))),
    apagar:id=>gravando(()=>pedir(`/fichas/${encodeURIComponent(id)}`,{method:"DELETE"})),
    salvarElemento:(id,e)=>gravando(()=>pedir("/elementos",json("POST",{...e,id:id||undefined}))),
    apagarElemento:id=>gravando(()=>pedir(`/elementos/${encodeURIComponent(id)}`,{method:"DELETE"}))
  };
}

/* ---------- Dados ---------- */
function novaFicha(){
  const d={nome:"Novo Personagem",idade:0,elemento:"",nivel:1,pv:10,pvMax:10,san:10,sanMax:10,pi:0,piMax:0,cor:0,def:0,ref:0,racional:50,mov:0,invAt:0,invMax:0,ute:"",armas:[],itens:[],pessoais:[],divinas:[],notas:"",retrato:""};
  ATRIBUTOS.forEach(([k])=>d["a_"+k]=0);PERICIAS.forEach((_,i)=>d["p"+i]=0);
  return{dono:user.uid,donoNome:user.nome,d};
}
const ficha=()=>fichas.find(f=>f.id===atual);

function mudar(k,v){
  const f=ficha();if(!f)return;
  if(pendente.id&&pendente.id!==atual)enviar();
  pendente.id=atual;pendente.c??={};
  if(!(k in antes))antes[k]=structuredClone(f.d[k]);
  f.d[k]=v;pendente.c[k]=v;
  clearTimeout(timer);timer=setTimeout(enviar,1500);status("Escrevendo…");
}
function resumo(k,a,b){
  if(k==="retrato")return"Retrato alterado";
  if(Array.isArray(b)){const n=x=>(x||[]).map(i=>i.nome||"sem nome").join(", ")||"vazio";
    return`${ROTULOS[k]}: ${n(a)} → ${n(b)}${(a||[]).length===b.length?" (conteúdo editado)":""}`}
  const c=x=>{if(k==="elemento")x=elementos.find(e=>e.id===x)?.nome??x;const s=String(x??"")||"vazio";return s.length>60?s.slice(0,60)+"…":s};
  return`${ROTULOS[k]||k}: ${c(a)} → ${c(b)}`;
}
async function enviar(){
  clearTimeout(timer);
  const{id,c}=pendente;if(!id)return;
  const velho=antes;pendente={};antes={};
  const mud=Object.keys(c).filter(k=>JSON.stringify(velho[k])!==JSON.stringify(c[k]));
  if(!mud.length)return status("Salvo");
  const campos=Object.fromEntries(mud.map(k=>[k,c[k]]));
  try{await api.salvar(id,campos,{quando:Date.now(),autor:user.nome,autorUid:user.uid,mestre:user.mestre,mudancas:mud.map(k=>resumo(k,velho[k],c[k]))});status("Salvo")}
  catch(e){status("Não foi salvo");aviso("Não foi possível salvar: "+e.message)}
}
function aviso(t){let e=$("#toast");if(!e){e=document.createElement("div");e.id="toast";e.setAttribute("role","alert");document.body.append(e)}e.textContent=t;clearTimeout(e.t);e.t=setTimeout(()=>e.remove(),7000)}
let armado="";
function confirmar(b){const c=JSON.stringify(b.dataset);if(armado===c){armado="";return true}armado=c;aviso("Clique de novo no mesmo botão para confirmar.");setTimeout(()=>{if(armado===c)armado=""},5000);return false}
function explicar(e){
  if(e instanceof MissingIdentityError)return"O login ainda não está ativo neste site.";
  const t=String(e?.message||""),st=e?.status;
  if(/not confirmed/i.test(t))return"Confirme seu e-mail antes de entrar: clique no link que enviamos para você.";
  if(/already (been )?registered|already exists/i.test(t))return"Esse e-mail já tem conta. Use Entrar.";
  if(/password/i.test(t)&&/least|short|weak|length/i.test(t))return"A senha precisa de pelo menos 6 caracteres.";
  if(/email/i.test(t)&&/invalid|valid/i.test(t)&&st===422)return"E-mail inválido.";
  if(e instanceof AuthError){
    if(st===400||st===401)return"E-mail ou senha incorretos. Se ainda não tem conta, use Criar conta.";
    if(st===403)return"O cadastro está fechado. Peça um convite ao mestre.";
    if(st===404)return"Conta não encontrada.";
    if(st===429)return"Muitas tentativas. Confira sua caixa de entrada ou espere alguns minutos.";
  }
  if(!(e instanceof AuthError)&&t)return t; // mensagens do próprio site e do servidor já vêm em português
  return"Não deu certo: "+t;
}
const status=t=>{const s=$("#status");if(s)s.textContent=t};
addEventListener("beforeunload",e=>{if(pendente.id){enviar();e.preventDefault()}});

/* ---------- Rolagens (d20) ---------- */
function d20(){const a=new Uint32Array(1);do crypto.getRandomValues(a);while(a[0]>=4294967280);return a[0]%20+1}
let modo="normal",modAttr="";
function rolar(titulo,bonus){
  let extra=0,nomeExtra="";
  const f=ficha();
  if(modAttr&&f&&!titulo.startsWith("Atributo")){extra=num(f.d["a_"+modAttr]);nomeExtra=" + "+ROTULOS["a_"+modAttr]}
  const r=modo==="normal"?[d20()]:[d20(),d20()];
  const dado=modo==="desv"?Math.min(...r):Math.max(...r);
  const manual=num($("#bonus")?.value);
  rolagens.unshift({titulo:titulo+nomeExtra,total:dado+bonus+extra+manual,det:`d20 [${r.join(", ")}] → ${dado} + ${bonus+extra+manual}`,crit:dado===20?"Acerto crítico!":dado===1?"Falha crítica!":""});
  rolagens=rolagens.slice(0,4);desenharDados();
}
function desenharDados(){
  const el=$("#dados");if(!user){el.innerHTML="";return}
  const b=$("#bonus")?.value||0;
  el.innerHTML=`<div class="barraDados"><input id="bonus" type="number" value="${esc(b)}" title="Bônus extra" aria-label="Bônus extra"><button data-a="d20">Rolar d20</button>${rolagens.length?'<button data-a="limpar" aria-label="Fechar rolagens">✕</button>':""}</div>`+
  rolagens.map((r,i)=>`<div class="res" style="opacity:${1-i*.22}"><div>${esc(r.titulo)}</div><b>${r.total}</b> <small>${esc(r.det)}</small><div>${r.crit}</div></div>`).join("");
}

/* ---------- Telas ---------- */
function cabecalho(){
  return`<header><h1>Histórias de um Tempo Extinto</h1><span>${esc(user.nome)}${user.mestre?" · Mestre":""}</span><button data-a="lista">Fichas</button>${user.mestre?'<button data-a="mestre">Mesa do Mestre</button>':""}<button data-a="sair">Sair</button></header>`;
}
function telaLogin(){
  return`<main style="max-width:430px"><div class="folha"><h1 class="titulo" style="font-size:34px">Histórias de um Tempo Extinto</h1><div class="sub">Arquivos e criações. Fichas de Player</div><form id="login">
  ${api.trocaSenha?`${api.trocaSenha.tipo==="invite"?'<p>Você foi convidado para a mesa. Escolha seu nome e uma senha.</p><label>Seu nome<input name="nome" maxlength="30" required></label>':'<p>Escolha uma nova senha para a sua conta.</p>'}<label>Nova senha<input name="senha" type="password" minlength="6" required autocomplete="new-password"></label><div class="linhab"><button type="button" data-a="enviarForm" value="novaSenha">Salvar senha</button></div>`
  :`<label>Nome (só no cadastro)<input name="nome" maxlength="30"></label><label>E-mail<input name="email" type="email" required autocomplete="email"></label><label>Senha<input name="senha" type="password" minlength="6" autocomplete="current-password"></label><label class="marcar"><input type="checkbox" name="mestre"> Sou mestre (só no cadastro)</label><div class="linhab"><button type="button" data-a="enviarForm" value="entrar">Entrar</button><button type="button" data-a="enviarForm" value="cadastrar">Criar conta</button><button type="button" data-a="enviarForm" value="recuperar">Esqueci a senha</button></div>`}
  <p id="erro" role="alert"></p></form></div></main>`;
}
function telaLista(){
  const cards=fichas.slice().sort((a,b)=>String(a.d.nome).localeCompare(String(b.d.nome))).map(f=>{const e=elementos.find(e=>e.id===f.d.elemento);
    return`<div class="folha"><h3>${esc(f.d.nome)}</h3><p>${esc(e?.nome||"Sem elemento")} · Nível ${esc(f.d.nivel)}<br>PV ${esc(f.d.pv)}/${esc(f.d.pvMax)} · SAN ${esc(f.d.san)}/${esc(f.d.sanMax)}${user.mestre?`<br><i>Jogador: ${esc(f.donoNome)}</i>`:""}</p><div class="linhab"><button data-a="abrir" data-id="${esc(f.id)}">Abrir</button><button class="perigo" data-a="apagar" data-id="${esc(f.id)}">Apagar</button></div></div>`}).join("");
  return`<main><div class="linhab" style="margin-bottom:22px"><button data-a="nova">+ Nova ficha</button><button data-a="importar">Importar ficha</button><input type="file" id="arqImport" accept=".json" hidden></div><div class="cartoes">${cards||'<div class="folha">Nenhuma ficha ainda. Crie a primeira.</div>'}</div></main>`;
}
function telaMestre(){
  return`<main><div class="folha"><h2>Elementos</h2><p>O que você cadastrar aqui aparece na lista de elementos das fichas.</p><form id="fElem"><input type="hidden" name="eid"><div class="dupla"><label>Nome<input name="nome" required maxlength="40"></label><label>Cor<input type="color" name="cor" value="#d9a552"></label></div><label>Foto do elemento</label><div class="elemFoto"><div id="prevFotoElem">${fotoElemHtml("")}</div><input type="hidden" name="foto"><input type="file" id="arqFotoElem" accept="image/*" hidden><div class="linhab" style="margin:0;flex-direction:column;align-items:stretch"><button type="button" class="mini" data-a="fotoElem">Escolher foto</button><button type="button" class="mini perigo" data-a="semFotoElem">Remover foto</button></div></div><label>Descrição<textarea name="desc"></textarea></label><label>Bônus e poderes do elemento<textarea name="poder"></textarea></label><div class="linhab"><button type="button" data-a="enviarForm">Salvar elemento</button><button type="reset" data-a="limparElem">Limpar</button></div></form>
  ${elementos.map(e=>`<div class="hist"><div class="elemLinha">${fotoOk(e.foto)?`<img class="fotoElem" src="${esc(e.foto)}" alt="">`:""}<div><b style="border-left:12px solid ${corOk(e.cor)};padding-left:8px">${esc(e.nome)}</b><div style="white-space:pre-wrap">${esc(e.desc)}</div></div></div><div class="linhab"><button class="mini" data-a="editElem" data-id="${esc(e.id)}">Editar</button><button class="mini perigo" data-a="delElem" data-id="${esc(e.id)}">Apagar</button></div></div>`).join("")}</div></main>`;
}
function engrenagem(d,cor){
  const dentes=Array.from({length:36},(_,i)=>`<rect x="242" y="8" width="16" height="22" rx="2" transform="rotate(${i*10} 250 250)"/>`).join("");
  const horas=["XII","I","II","III","IV","V","VI","VII","VIII","IX","X","XI"].map((h,i)=>`<text x="250" y="58" transform="rotate(${i*30} 250 250)">${h}</text>`).join("");
  const pos=[[50,17],[81.4,39.8],[69.4,76.7],[30.6,76.7],[18.6,39.8]];
  return`<div class="engrenagem" style="--cor:${cor}"><svg viewBox="0 0 500 500" aria-hidden="true"><defs><radialGradient id="face"><stop offset="0" stop-color="#4a301a"/><stop offset="1" stop-color="#120b06"/></radialGradient><linearGradient id="ouro" x2="1" y2="1"><stop stop-color="#f0d193"/><stop offset=".5" stop-color="#8a642d"/><stop offset="1" stop-color="#d4ab62"/></linearGradient></defs>
  <g class="roda" fill="url(#ouro)">${dentes}</g><circle cx="250" cy="250" r="225" fill="url(#face)" stroke="url(#ouro)" stroke-width="9"/>
  <g fill="#d9b979" font-family="Cinzel,serif" font-size="17" text-anchor="middle">${horas}</g>
  <g fill="none" stroke="url(#ouro)"><circle cx="250" cy="250" r="180" stroke-width="2"/><circle cx="250" cy="250" r="172" stroke-width="7" stroke-dasharray="1 8"/>
  <ellipse cx="250" cy="250" rx="180" ry="68" transform="rotate(30 250 250)" stroke-width="4"/><ellipse cx="250" cy="250" rx="180" ry="68" transform="rotate(-30 250 250)" stroke-width="4"/><ellipse cx="250" cy="250" rx="62" ry="180" stroke-width="2"/>
  <circle cx="250" cy="250" r="105" stroke="${cor}" stroke-width="3" stroke-dasharray="40 8 4 8"/></g>
  ${pos.map(([x,y])=>`<line x1="250" y1="250" x2="${x*5}" y2="${y*5}" stroke="url(#ouro)" stroke-width="4"/>`).join("")}</svg>
  ${ATRIBUTOS.map(([k,n],i)=>`<div class="attr" style="left:${pos[i][0]}%;top:${pos[i][1]}%"><button data-a="rolAttr" data-k="${k}" title="Rolar ${n}">${n}</button><input type="number" data-k="a_${k}" value="${esc(d["a_"+k])}" aria-label="${n}"></div>`).join("")}
  <div class="attr centro"><label style="margin:0">Nível</label><input type="number" data-k="nivel" value="${esc(d.nivel)}" aria-label="Nível"></div></div>`;
}
const campo=(d,k,t="number",r=ROTULOS[k])=>`<label>${r}<input type="${t}" data-k="${k}" value="${esc(d[k])}"></label>`;
function recurso(d,k,max,nome,cor){
  const m=Math.max(0,num(d[max])),n=Math.min(m,60),on=m?Math.round(Math.max(0,Math.min(num(d[k]),m))/m*n):0;
  return`<div class="caixa"><h3>${nome}</h3><div class="recurso"><button class="mini" data-a="passo" data-k="${k}" data-n="-1" aria-label="Diminuir ${nome}">−</button><input type="number" data-k="${k}" value="${esc(d[k])}" aria-label="${ROTULOS[k]}">/<input type="number" data-k="${max}" value="${esc(d[max])}" aria-label="${ROTULOS[max]}"><button class="mini" data-a="passo" data-k="${k}" data-n="1" aria-label="Aumentar ${nome}">+</button></div><div class="barra" style="--c:${cor}">${Array.from({length:n},(_,i)=>`<i class="${i<on?"on":""}"></i>`).join("")}</div></div>`;
}
function barras(){const d=ficha().d;document.querySelectorAll(".barra").forEach((el,j)=>{const k=["pv","san","pi"][j],m=Math.max(0,num(d[k+"Max"])),n=Math.min(m,60),on=m?Math.round(Math.max(0,Math.min(num(d[k]),m))/m*n):0;el.innerHTML=Array.from({length:n},(_,i)=>`<i class="${i<on?"on":""}"></i>`).join("")})}
const ABAS=[["armas","Armas"],["itens","Inventário"],["pessoais","Hab. pessoais"],["divinas","Hab. divinas"],["elem","Elemento"],["notas","Anotações"],["hist","Histórico"]];
function conteudoAba(d,e){
  const inp=(l,i,k,ph,t="text")=>`<input type="${t}" data-l="${l}" data-i="${i}" data-c="${k}" value="${esc(l&&d[l][i][k])}" placeholder="${ph}" aria-label="${ph}">`;
  const del=(l,i)=>`<button class="mini perigo" data-a="delItem" data-l="${l}" data-i="${i}" aria-label="Remover">✕</button>`;
  const add=(l,t)=>`<div class="linhab"><button data-a="addItem" data-l="${l}">+ ${t}</button></div>`;
  if(aba==="armas")return d.armas.map((a,i)=>`<div class="item arma">${inp("armas",i,"nome","Arma")}${inp("armas",i,"bonus","Bônus","number")}${inp("armas",i,"dano","Dano")}<button class="mini" data-a="atacar" data-i="${i}">Atacar</button>${del("armas",i)}</div>`).join("")+add("armas","Arma");
  if(aba==="itens")return d.itens.map((a,i)=>`<div class="item inv">${inp("itens",i,"nome","Item")}${inp("itens",i,"qtd","Qtd.","number")}${del("itens",i)}</div>`).join("")+add("itens","Item");
  if(aba==="pessoais"||aba==="divinas")return d[aba].map((a,i)=>`<div class="item">${inp(aba,i,"nome","Nome da habilidade")}${inp(aba,i,"custo","Custo / uso")}<textarea data-l="${aba}" data-i="${i}" data-c="desc" placeholder="Descrição" aria-label="Descrição">${esc(a.desc)}</textarea><div>${del(aba,i)}</div></div>`).join("")+add(aba,"Habilidade");
  if(aba==="elem")return`<label>Elemento<select data-k="elemento"><option value="">Nenhum</option>${elementos.map(x=>`<option value="${esc(x.id)}" ${x.id===d.elemento?"selected":""}>${esc(x.nome)}</option>`).join("")}</select></label>${e?`<h3 style="border-bottom:4px solid ${corOk(e.cor)}">${esc(e.nome)}</h3>${fotoOk(e.foto)?`<img class="fotoElem grande" src="${esc(e.foto)}" alt="Foto do elemento ${esc(e.nome)}">`:""}<p style="white-space:pre-wrap">${esc(e.desc)}</p><p style="white-space:pre-wrap">${esc(e.poder)}</p>`:`<p>${elementos.length?"Escolha um elemento.":"O mestre ainda não cadastrou elementos."}</p>`}`;
  if(aba==="notas")return`<textarea data-k="notas" style="min-height:240px" aria-label="Anotações">${esc(d.notas)}</textarea>`;
  return historico.map(h=>`<div class="hist"><b>${esc(h.autor)}${h.mestre?" (Mestre)":""}</b> · ${esc(new Date(h.quando).toLocaleString("pt-BR"))}<br>${(h.mudancas||[]).map(esc).join("<br>")}</div>`).join("")||"<p>Nenhuma edição registrada.</p>";
}
function telaFicha(){
  const f=ficha();if(!f)return telaLista();
  const d=f.d,e=elementos.find(e=>e.id===d.elemento),cor=corOk(e?.cor),r=Math.max(0,Math.min(100,num(d.racional)));
  const foto=String(d.retrato).startsWith("data:image/")?`<img class="retrato" data-a="foto" src="${esc(d.retrato)}" alt="Retrato (clique para trocar)">`:`<button class="retrato" data-a="foto">Adicionar retrato</button>`;
  return`<main><div class="linhab"><button data-a="lista">← Voltar</button><button data-a="exportar">Exportar</button><button data-a="imprimir">Imprimir</button><span id="status" style="color:var(--papel)" role="status">${pendente.id?"Escrevendo…":"Salvo"}</span></div>
  <div class="folha"><h2 class="titulo" id="titulo">${esc(d.nome)}</h2><div class="sub">Ficha de personagem · ${esc(e?.nome||"sem elemento")} · jogador: ${esc(f.donoNome)}</div>
  <div class="topo"><div class="caixa"><h3>Identidade</h3>${campo(d,"nome","text")}<div class="dupla">${campo(d,"idade")}${campo(d,"nivel")}</div><label>Elemento<select data-k="elemento"><option value="">Nenhum</option>${elementos.map(x=>`<option value="${esc(x.id)}" ${x.id===d.elemento?"selected":""}>${esc(x.nome)}</option>`).join("")}</select></label></div>
  <div>${foto}<input type="file" id="arqFoto" accept="image/*" hidden></div>
  <div class="caixa"><h3>Combate</h3><div class="dupla">${campo(d,"cor")}${campo(d,"def")}${campo(d,"ref")}${campo(d,"mov")}</div></div></div>
  <div class="meio"><div>${recurso(d,"pv","pvMax","Pontos de Vida","#8f2418")}${recurso(d,"san","sanMax","Sanidade","#2f5f8a")}${recurso(d,"pi","piMax","Inspiração","#a8791f")}</div>
  ${engrenagem(d,cor)}
  <div><div class="caixa"><h3>Mente</h3><div class="dupla"><label>Racional %<input type="number" min="0" max="100" data-k="racional" value="${r}"></label><label>Emocional %<input type="number" min="0" max="100" data-k="emocional" value="${100-r}"></label></div><input type="range" min="0" max="100" data-k="emocional" value="${100-r}" aria-label="Balança entre racional e emocional"></div>
  <div class="caixa"><h3>Inventário Padrão</h3><div class="recurso"><input type="number" data-k="invAt" value="${esc(d.invAt)}" aria-label="Inventário atual">/<input type="number" data-k="invMax" value="${esc(d.invMax)}" aria-label="Inventário máximo"></div></div>
  <div class="caixa"><h3>Utensílios</h3><textarea data-k="ute" aria-label="Utensílios">${esc(d.ute)}</textarea></div></div></div>
  <div class="base"><div class="caixa pericias"><h3>Perícias</h3><label>Somar atributo na rolagem<select id="modAttr"><option value="">Nenhum</option>${ATRIBUTOS.map(([k,n])=>`<option value="${k}" ${k===modAttr?"selected":""}>${n}</option>`).join("")}</select></label><label>Tipo de rolagem<select id="modo">${[["normal","Normal"],["vant","Vantagem"],["desv","Desvantagem"]].map(([k,n])=>`<option value="${k}" ${k===modo?"selected":""}>${n}</option>`).join("")}</select></label>
  ${PERICIAS.map((n,i)=>`<div class="linha"><button data-a="rolPer" data-i="${i}">${n}</button><input type="number" data-k="p${i}" value="${esc(d["p"+i])}" aria-label="${n}"></div>`).join("")}</div>
  <div class="caixa"><div class="abas">${ABAS.filter(a=>a[0]!=="hist"||user.mestre).map(([k,n])=>`<button data-a="aba" data-k="${k}" class="${k===aba?"ativa":""}">${n}</button>`).join("")}</div>${conteudoAba(d,e)}</div></div></div></main>`;
}
function desenhar(){
  const a=document.activeElement,chave=a&&a.matches?.("input,textarea,select")?["id","name","data-k","data-l","data-i","data-c","type"].filter(n=>a.hasAttribute(n)).map(n=>`[${n}="${CSS.escape(a.getAttribute(n))}"]`).join(""):"";
  let sel;try{sel=[a.selectionStart,a.selectionEnd]}catch{}
  const form=$("#fElem"),guardado=form&&[...new FormData(form)];
  $("#app").innerHTML=!user?telaLogin():cabecalho()+(tela==="ficha"?telaFicha():tela==="mestre"&&user.mestre?telaMestre():telaLista());
  if(guardado&&$("#fElem")){for(const[k,v]of guardado)$("#fElem").elements[k].value=v;fotoElem($("#fElem").elements.foto.value)}
  if(chave){const n=$(a.tagName.toLowerCase()+chave);if(n){n.focus({preventScroll:true});try{if(sel[0]!=null)n.setSelectionRange(...sel)}catch{}}}
  desenharDados();
}

/* ---------- Eventos ---------- */
let pararHist=()=>{};
function abrir(id){enviar();atual=id;tela="ficha";aba="armas";historico=[];pararHist();pararHist=()=>{};
  if(user.mestre)pararHist=api.historico(id,h=>{historico=h;if(aba==="hist")desenhar()});desenhar();scrollTo(0,0)}
function baixar(nome,obj){const l=document.createElement("a");l.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"}));l.download=nome;l.click();URL.revokeObjectURL(l.href)}
const lista=l=>structuredClone(ficha().d[l]);

document.addEventListener("click",async ev=>{
  const b=ev.target.closest("[data-a]");if(!b)return;
  const{a,id,k,l,i,n}=b.dataset;
  try{
    if(a==="lista"||a==="mestre"){enviar();tela=a;atual=null;pararHist();desenhar()}
    else if(a==="sair"){await enviar();api.sair()}
    else if(a==="nova")abrir(await api.criar(novaFicha()));
    else if(a==="abrir")abrir(id);
    else if(a==="apagar"){if(confirmar(b))await api.apagar(id)}
    else if(a==="aba"){aba=k;desenhar()}
    else if(a==="passo"){mudar(k,num(ficha().d[k])+num(n));desenhar()}
    else if(a==="addItem"){const x=lista(l);x.push({nome:"",...(l==="armas"?{bonus:0,dano:""}:l==="itens"?{qtd:1}:{custo:"",desc:""})});mudar(l,x);desenhar()}
    else if(a==="delItem"){if(!confirmar(b))return;const x=lista(l);x.splice(+i,1);mudar(l,x);desenhar()}
    else if(a==="rolPer")rolar(PERICIAS[i],num(ficha().d["p"+i]));
    else if(a==="rolAttr")rolar("Atributo: "+ROTULOS["a_"+k],num(ficha().d["a_"+k]));
    else if(a==="atacar"){const x=ficha().d.armas[i];rolar(`Ataque: ${x.nome||"arma"} (dano ${x.dano||"?"})`,num(x.bonus))}
    else if(a==="d20")rolar("Rolagem livre",0);
    else if(a==="limpar"){rolagens=[];desenharDados()}
    else if(a==="enviarForm")await enviarForm(b.closest("form"),b.value);
    else if(a==="foto")$("#arqFoto").click();
    else if(a==="importar")$("#arqImport").click();
    else if(a==="exportar")baixar((ficha().d.nome.replace(/[^\p{L}\p{N} _-]/gu,"")||"ficha")+".json",ficha().d);
    else if(a==="imprimir")print();
    else if(a==="editElem"){const e=elementos.find(e=>e.id===id),f=$("#fElem");for(const c of["eid","nome","cor","desc","poder"])f.elements[c].value=(c==="eid"?e.id:e[c])||"";fotoElem(fotoOk(e.foto)?e.foto:"");f.scrollIntoView()}
    else if(a==="fotoElem")$("#arqFotoElem").click();
    else if(a==="semFotoElem")fotoElem("");
    else if(a==="delElem"){if(confirmar(b))await api.apagarElemento(id)}
    else if(a==="limparElem"){$("#fElem").elements.eid.value="";fotoElem("")}
  }catch(e){aviso(e.message)}
});
document.addEventListener("input",ev=>{
  const t=ev.target,{k,l,i,c}=t.dataset;
  if(t.id==="modo")return modo=t.value;
  if(t.id==="modAttr")return modAttr=t.value;
  if(!ficha())return;
  const v=t.type==="number"||t.type==="range"?num(t.value):t.value;
  if(l){const x=lista(l);x[i][c]=v;mudar(l,x)}
  else if(k==="emocional"||k==="racional"){const p=Math.max(0,Math.min(100,num(v)));mudar("racional",k==="racional"?p:100-p);
    document.querySelectorAll('[data-k="racional"],[data-k="emocional"]').forEach(o=>{if(o!==t)o.value=o.dataset.k===k?p:100-p})}
  else if(k){mudar(k,v);if(/^(pv|san|pi)(Max)?$/.test(k))barras();if(k==="nome")$("#titulo").textContent=v;document.querySelectorAll(`[data-k="${k}"]`).forEach(o=>{if(o!==t&&o.tagName!=="BUTTON")o.value=v})}
});
// Reduz a imagem (lado maior até `max` px) e devolve uma data URL JPEG.
function reduzir(arq,max,cb){const img=new Image(),url=URL.createObjectURL(arq);img.onerror=()=>{URL.revokeObjectURL(url);aviso("Não consegui ler essa imagem.")};img.onload=()=>{const s=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement("canvas");c.width=Math.round(img.width*s);c.height=Math.round(img.height*s);const g=c.getContext("2d");g.fillStyle="#fff";g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);cb(c.toDataURL("image/jpeg",.8))};img.src=url}
const fotoOk=u=>/^data:image\/(jpeg|png|webp);base64,/.test(String(u||""));
const fotoElemHtml=u=>fotoOk(u)?`<img class="fotoElem" src="${esc(u)}" alt="Foto do elemento">`:`<div class="fotoVazia">Sem foto</div>`;
// Põe a foto escolhida no formulário de elementos (ou tira, com "").
function fotoElem(u){const f=$("#fElem");if(!f)return;f.elements.foto.value=u;$("#prevFotoElem").innerHTML=fotoElemHtml(u)}
document.addEventListener("change",ev=>{
  const t=ev.target;
  if(t.id==="arqFoto"&&t.files[0])reduzir(t.files[0],500,u=>{mudar("retrato",u);desenhar()});
  else if(t.id==="arqFotoElem"&&t.files[0]){reduzir(t.files[0],400,fotoElem);t.value=""}
  else if(t.id==="arqImport"&&t.files[0])t.files[0].text().then(async s=>{const j=JSON.parse(s),f=novaFicha();for(const k in f.d)if(k in j&&typeof j[k]===typeof f.d[k]&&Array.isArray(j[k])===Array.isArray(f.d[k]))f.d[k]=j[k];abrir(await api.criar(f))}).catch(()=>aviso("Arquivo de ficha inválido."));
  else if(t.dataset.k==="elemento")desenhar();
});
document.addEventListener("submit",ev=>{ev.preventDefault();enviarForm(ev.target,ev.submitter?.value)});
document.addEventListener("keydown",ev=>{if(ev.key==="Enter"&&ev.target.matches("form input")){ev.preventDefault();enviarForm(ev.target.form)}});
async function enviarForm(f,acao){
  const v=Object.fromEntries(new FormData(f)),q=acao||(api.trocaSenha?"novaSenha":"entrar");
  if(q!=="recuperar"&&!f.reportValidity())return;
  try{
    if(f.id==="fElem"){const{eid,...e}=v;await api.salvarElemento(eid,e);const n=$("#fElem");n.reset();n.elements.eid.value="";fotoElem("")}
    else if(q==="novaSenha"){if(String(v.senha).length<6)throw Error("A senha precisa de pelo menos 6 caracteres.");await api.definirSenha(String(v.nome||"").trim(),v.senha)}
    else{
      if(q==="recuperar"){if(!v.email)throw Error("Digite seu e-mail para receber o link.");await api.recuperar(v.email);$("#erro").textContent="Se o e-mail estiver cadastrado, você receberá o link."}
      else if(!v.senha)throw Error("Digite a senha.");
      else if(q==="cadastrar"){if(!v.nome.trim())throw Error("Preencha o nome para criar a conta.");const msg=await api.cadastrar(v.nome.trim(),v.email,v.senha,v.mestre==="on");if(msg&&$("#erro"))$("#erro").textContent=msg}
      else await api.entrar(v.email,v.senha)}
  }catch(e){const x=$("#erro");x?x.textContent=explicar(e):aviso(explicar(e))}
}

/* ---------- Início ---------- */
let parar=[];
try{
  api=apiNetlify();
  api.iniciar(u=>{parar.forEach(p=>p());parar=[];pararHist();user=u;fichas=[];elementos=[];tela="lista";atual=null;rolagens=[];desenhar();
    if(u){parar.push(api.fichas(u,x=>{
        if(pendente.id){const f=x.find(f=>f.id===pendente.id);if(f)Object.assign(f.d,pendente.c)}
        const mudou=JSON.stringify(x)!==JSON.stringify(fichas);fichas=x;if(mudou&&tela!=="mestre")desenhar()}));
      parar.push(api.elementos(x=>{elementos=x;desenhar()}))}});
}catch(e){$("#app").innerHTML=`<p class="aviso">Falha ao iniciar: ${esc(e.message)}</p>`}
