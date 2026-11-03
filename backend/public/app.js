import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';

const cfg = window.APP_CONFIG || {};
const firebaseApp = initializeApp(cfg);
const auth = getAuth(firebaseApp);
const $ = (id) => document.getElementById(id);
let socket = null, currentMatch = null, locked = false, activeQueue = false;
const moves = { rock:'Piedra', paper:'Papel', scissors:'Tijera' };
function message(id, text, error=false) { const el=$(id); el.textContent=text||''; el.classList.toggle('error',!!error); }
function show(el, yes=true) { $(el).classList.toggle('hidden',!yes); }
function setStatus(text,live=false) { $('status').textContent=text; $('status').classList.toggle('live',live); }
function setMovesEnabled(enabled) { document.querySelectorAll('[data-move]').forEach(b=>b.disabled=!enabled); }
function renderBalance(n) {
  const el = $('balance');
  const amount = document.createTextNode(`${Number(n).toLocaleString('es-CO')} `);
  const unit = document.createElement('small');
  unit.textContent = 'CR';
  el.replaceChildren(amount, unit);
}
async function authAction(kind) {
  message('auth-message',''); const email=$('email').value.trim(), password=$('password').value;
  if(!email||password.length<6) return message('auth-message','Escribe un correo válido y una contraseña de al menos 6 caracteres.',true);
  try { if(kind==='login') await signInWithEmailAndPassword(auth,email,password); else await createUserWithEmailAndPassword(auth,email,password); }
  catch(e) { message('auth-message',friendlyAuthError(e.code),true); }
}
function friendlyAuthError(code) { const map={'auth/invalid-email':'El correo no es válido.','auth/invalid-credential':'Correo o contraseña incorrectos.','auth/email-already-in-use':'Ese correo ya tiene una cuenta.','auth/weak-password':'Usa una contraseña más segura.','auth/too-many-requests':'Demasiados intentos. Espera un momento.'}; return map[code]||'No se pudo completar el acceso. Revisa los datos e inténtalo de nuevo.'; }
$('login').addEventListener('click',()=>authAction('login'));
$('register').addEventListener('click',()=>authAction('register'));
$('signout').addEventListener('click',async()=>{if(socket)socket.disconnect();socket=null;await signOut(auth);});
onAuthStateChanged(auth, async (user)=>{
  if(!user){if(socket)socket.disconnect();socket=null;show('auth-panel',true);show('game-panel',false);show('signout',false);return;}
  show('auth-panel',false);show('game-panel',true);show('signout',true);
  try {
    const token=await user.getIdToken();
    socket=window.io({auth:{token},transports:['websocket','polling']});
    socket.on('connect_error',e=>message('move-message',e.message==='AUTH_INVALID'?'La sesión no es válida. Vuelve a iniciar sesión.':'No se pudo conectar con el servidor.',true));
    socket.on('connected',data=>{renderBalance(data.user.balance);$('stake').textContent=`${data.stake} CR`;setStatus('LISTO');});
    socket.on('me',data=>renderBalance(data.user.balance));
    socket.on('queue_waiting',data=>{activeQueue=true;setStatus('BUSCANDO',true);$('game-title').textContent='Buscando rival';message('game-message',data.message);show('queue',false);show('cancel-queue',true);});
    socket.on('queue_left',()=>{activeQueue=false;setStatus('LISTO');$('game-title').textContent='Encuentra un rival';message('game-message','Búsqueda cancelada.');show('queue',true);show('cancel-queue',false);});
    socket.on('match_found',data=>{currentMatch=data.matchId;locked=false;activeQueue=false;setStatus('PARTIDA',true);$('game-title').textContent='Partida en curso';message('game-message',`Rival: ${data.opponent.name}. Elige tu movimiento; no podrás cambiarlo después.`);message('move-message','');show('queue',false);show('cancel-queue',false);setMovesEnabled(true);document.querySelectorAll('.move').forEach(b=>b.classList.remove('selected'));});
    socket.on('match_resumed',data=>{
      currentMatch=data.matchId;
      locked=Boolean(data.locked);
      activeQueue=false;
      setStatus(locked?'ESPERANDO':'PARTIDA',true);
      $('game-title').textContent='Partida recuperada';
      message('game-message',`Reconectado. Rival: ${data.opponent.name}.`);
      document.querySelectorAll('.move').forEach(b=>b.classList.remove('selected'));
      if(data.ownMove){
        const ownButton=document.querySelector(`[data-move="${data.ownMove}"]`);
        if(ownButton)ownButton.classList.add('selected');
      }
      setMovesEnabled(!locked);
      show('queue',false);
      show('cancel-queue',false);
      if(locked&&data.opponentLocked){
        message('move-message','Ambos movimientos están sellados. Resolviendo partida…');
        setStatus('RESOLVIENDO',true);
      }else if(locked){
        message('move-message','Tu movimiento sigue sellado. Esperando al rival…');
      }else if(data.opponentLocked){
        message('move-message','El rival ya selló su movimiento. Elige el tuyo.');
      }else{
        message('move-message','Puedes continuar la partida.');
      }
    });
    socket.on('opponent_disconnected',data=>{
      if(currentMatch!==data.matchId)return;
      setStatus('RIVAL DESCONECTADO',true);
      message('game-message','Tu rival perdió la conexión. La partida se cancelará si no vuelve en 30 segundos.');
    });
    socket.on('opponent_reconnected',data=>{
      if(currentMatch!==data.matchId)return;
      setStatus(locked?'ESPERANDO':'PARTIDA',true);
      message('game-message','Tu rival volvió a conectarse. La partida continúa.');
    });
    socket.on('match_cancelled',data=>{
      if(currentMatch&&data.matchId!==currentMatch)return;
      currentMatch=null;
      locked=false;
      activeQueue=false;
      setMovesEnabled(false);
      document.querySelectorAll('.move').forEach(b=>b.classList.remove('selected'));
      setStatus('CANCELADA');
      $('game-title').textContent='Partida cancelada';
      message('game-message',data.message||'La partida se canceló. No se modificaron los créditos.');
      message('move-message','');
      show('queue',true);
      show('cancel-queue',false);
    });
    socket.on('move_locked',data=>{locked=true;setMovesEnabled(false);message('move-message','Movimiento sellado. Esperando al rival…');setStatus('ESPERANDO',true);});
    socket.on('opponent_locked',()=>{if(locked)message('move-message','Ambos movimientos están registrados. Resolviendo partida…');});
    socket.on('match_result',data=>{
      currentMatch=null;locked=false;setMovesEnabled(false);renderBalance(data.balances[user.uid]);setStatus('FINALIZADA');$('game-title').textContent='Resultado de la partida';
      const myMove=data.moves[user.uid], oppUid=Object.keys(data.moves).find(uid=>uid!==user.uid), oppMove=data.moves[oppUid];
      let outcome='Empate', cls=''; if(data.winnerUid===user.uid){outcome='Victoria';cls='result-win';} else if(data.winnerUid){outcome='Derrota';cls='result-loss';}
      const delta=data.balances[user.uid];
      const history = $('history');
      const resultRow = document.createElement('div');
      resultRow.className = 'history-result';

      const details = document.createElement('div');
      const outcomeLabel = document.createElement('strong');
      outcomeLabel.textContent = outcome;
      const moveLabel = document.createElement('span');
      moveLabel.textContent = `Tú: ${moves[myMove]} · Rival: ${moves[oppMove]}`;
      details.append(outcomeLabel, document.createElement('br'), moveLabel);

      const amountLabel = document.createElement('strong');
      amountLabel.className = cls;
      amountLabel.textContent = `${data.winnerUid===user.uid?'+':''}${data.winnerUid===oppUid?'-':''}${data.winnerUid?data.stake:0} CR`;
      resultRow.append(details, amountLabel);

      const finePrint = document.createElement('p');
      finePrint.className = 'fine-print';
      finePrint.textContent = `Partida ${String(data.matchId).slice(0,8)} · Compromisos SHA-256 registrados en el servidor.`;
      history.replaceChildren(resultRow, finePrint);
      message('game-message',outcome==='Victoria'?'Ganaste la partida.':outcome==='Derrota'?'Esta vez ganó tu rival.':'Empate: no se modificó el saldo.');message('move-message','');show('queue',true);show('cancel-queue',false);
    });
    socket.on('game_error',data=>message('move-message',data.message,true));
    socket.on('disconnect',()=>{setStatus('DESCONECTADO');setMovesEnabled(false);});
  } catch { message('move-message','No se pudo iniciar la conexión.'); }
});
$('queue').addEventListener('click',()=>{if(!socket||!socket.connected)return message('move-message','El servidor todavía no está conectado.',true);message('move-message','');socket.emit('join_queue');});
$('cancel-queue').addEventListener('click',()=>{if(socket)socket.emit('leave_queue');});
document.querySelectorAll('[data-move]').forEach(button=>button.addEventListener('click',()=>{
  if(!socket||!currentMatch||locked)return;
  const move=button.dataset.move;
  const random=new Uint8Array(24);crypto.getRandomValues(random);const nonce=Array.from(random,b=>b.toString(16).padStart(2,'0')).join('');
  button.classList.add('selected');message('move-message','Registrando movimiento…');
  socket.emit('play_move',{matchId:currentMatch,move,nonce});
}));
