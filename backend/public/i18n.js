(() => {
  'use strict';

  const dictionaries = {
    en: {
      'MODO PRUEBA':'DEMO MODE','Cerrar sesión':'Sign out',
      'JUEGO MULTIJUGADOR':'MULTIPLAYER GAME','Tu siguiente movimiento':'Your next move',
      'lo decide la estrategia.':'is decided by strategy.',
      'Piedra, papel o tijera. Partidas en tiempo real con créditos de prueba.':'Rock, paper, scissors. Real-time matches with demo credits.',
      'ACCESO':'ACCOUNT','Entra a la arena':'Enter the arena',
      'Inicia sesión o crea una cuenta para guardar tu progreso.':'Sign in or create an account to save your progress.',
      'Correo electrónico':'Email address','Contraseña':'Password','Mínimo 6 caracteres':'At least 6 characters',
      'Iniciar sesión':'Sign in','Crear cuenta':'Create account','SALDO DE PRUEBA':'DEMO BALANCE',
      'Los créditos no tienen valor monetario.':'Credits have no monetary value.',
      'Entrada por partida':'Entry per match','SALA DE JUEGO':'GAME ROOM',
      'Encuentra un rival':'Find an opponent','LISTO':'READY',
      'Busca un oponente para comenzar una partida.':'Find an opponent to start a match.',
      'Piedra':'Rock','Fuerza':'Strength','Papel':'Paper','Control':'Control',
      'Tijera':'Scissors','Precisión':'Precision','Buscar rival':'Find opponent',
      'Cancelar búsqueda':'Cancel search','ACTIVIDAD':'ACTIVITY','Última partida':'Latest match',
      'Tus resultados aparecerán aquí al terminar una partida.':'Your results will appear here when a match ends.',
      'Las partidas y los saldos se gestionan en el servidor. Este prototipo utiliza únicamente créditos de prueba.':'Matches and balances are managed by the server. This prototype uses demo credits only.',
      'Prototipo · Sin apuestas ni pagos reales':'Prototype · No betting or real payments',
      'Victoria':'Victory','Derrota':'Defeat','Empate':'Draw',
      'Buscando rival':'Finding an opponent','Partida en curso':'Match in progress',
      'Partida recuperada':'Match resumed','Partida cancelada':'Match cancelled',
      'Resultado de la partida':'Match result','BUSCANDO':'SEARCHING',
      'PARTIDA':'IN MATCH','ESPERANDO':'WAITING','RESOLVIENDO':'RESOLVING',
      'CANCELADA':'CANCELLED','FINALIZADA':'FINISHED','DESCONECTADO':'DISCONNECTED',
      'RIVAL DESCONECTADO':'OPPONENT DISCONNECTED',
      'Búsqueda cancelada.':'Search cancelled.',
      'Movimiento sellado. Esperando al rival…':'Move locked. Waiting for your opponent…',
      'Ambos movimientos están sellados. Resolviendo partida…':'Both moves are locked. Resolving match…',
      'Ambos movimientos están registrados. Resolviendo partida…':'Both moves are registered. Resolving match…',
      'Tu movimiento sigue sellado. Esperando al rival…':'Your move is locked. Waiting for your opponent…',
      'El rival ya selló su movimiento. Elige el tuyo.':'Your opponent has locked their move. Choose yours.',
      'Puedes continuar la partida.':'You can continue the match.',
      'Tu rival volvió a conectarse. La partida continúa.':'Your opponent reconnected. The match continues.',
      'Ganaste la partida.':'You won the match.',
      'Esta vez ganó tu rival.':'Your opponent won this time.',
      'Empate: no se modificó el saldo.':'Draw: your balance has not changed.',
      'Registrando movimiento…':'Registering move…',
      'El servidor todavía no está conectado.':'The server is not connected yet.',
      'No se pudo iniciar la conexión.':'Could not start the connection.',
      'No se pudo conectar con el servidor.':'Could not connect to the server.',
      'La sesión no es válida. Vuelve a iniciar sesión.':'Your session is invalid. Please sign in again.',
      'Escribe un correo válido y una contraseña de al menos 6 caracteres.':'Enter a valid email and a password of at least 6 characters.',
      'Correo o contraseña incorrectos.':'Incorrect email or password.',
      'Ese correo ya tiene una cuenta.':'An account already exists for this email.',
      'Usa una contraseña más segura.':'Choose a stronger password.',
      'Demasiados intentos. Espera un momento.':'Too many attempts. Please wait a moment.',
      'Demasiadas solicitudes. Espera unos segundos.':'Too many requests. Wait a few seconds.',
      'Ya estás en una partida o en cola.':'You are already in a match or queue.',
      'No tienes créditos de prueba suficientes.':'You do not have enough demo credits.',
      'No se pudo entrar a la cola. Inténtalo de nuevo.':'Could not join the queue. Try again.',
      'Movimiento inválido.':'Invalid move.',
      'La partida no está disponible.':'The match is not available.',
      'Ya registraste tu movimiento.':'You have already submitted your move.',
      'La partida se canceló. No se modificaron los créditos.':'The match was cancelled. Credits were not changed.',
      'No se pudo liquidar la partida de prueba. Vuelve a la sala.':'Could not settle the demo match. Return to the game room.'
    },
    'pt-BR': {
      'MODO PRUEBA':'MODO DE TESTE','Cerrar sesión':'Sair',
      'JUEGO MULTIJUGADOR':'JOGO MULTIJOGADOR','Tu siguiente movimiento':'Sua próxima jogada',
      'lo decide la estrategia.':'depende da estratégia.',
      'Piedra, papel o tijera. Partidas en tiempo real con créditos de prueba.':'Pedra, papel e tesoura. Partidas em tempo real com créditos de teste.',
      'ACCESO':'ACESSO','Entra a la arena':'Entre na arena',
      'Inicia sesión o crea una cuenta para guardar tu progreso.':'Entre ou crie uma conta para salvar seu progresso.',
      'Correo electrónico':'E-mail','Contraseña':'Senha','Mínimo 6 caracteres':'Mínimo de 6 caracteres',
      'Iniciar sesión':'Entrar','Crear cuenta':'Criar conta','SALDO DE PRUEBA':'SALDO DE TESTE',
      'Los créditos no tienen valor monetario.':'Os créditos não têm valor monetário.',
      'Entrada por partida':'Entrada por partida','SALA DE JUEGO':'SALA DE JOGO',
      'Encuentra un rival':'Encontre um oponente','LISTO':'PRONTO',
      'Busca un oponente para comenzar una partida.':'Encontre um oponente para começar uma partida.',
      'Piedra':'Pedra','Fuerza':'Força','Papel':'Papel','Control':'Controle',
      'Tijera':'Tesoura','Precisión':'Precisão','Buscar rival':'Buscar oponente',
      'Cancelar búsqueda':'Cancelar busca','ACTIVIDAD':'ATIVIDADE','Última partida':'Última partida',
      'Tus resultados aparecerán aquí al terminar una partida.':'Seus resultados aparecerão aqui quando a partida terminar.',
      'Las partidas y los saldos se gestionan en el servidor. Este prototipo utiliza únicamente créditos de prueba.':'As partidas e os saldos são gerenciados no servidor. Este protótipo utiliza apenas créditos de teste.',
      'Prototipo · Sin apuestas ni pagos reales':'Protótipo · Sem apostas ou pagamentos reais',
      'Victoria':'Vitória','Derrota':'Derrota','Empate':'Empate',
      'Buscando rival':'Buscando oponente','Partida en curso':'Partida em andamento',
      'Partida recuperada':'Partida retomada','Partida cancelada':'Partida cancelada',
      'Resultado de la partida':'Resultado da partida','BUSCANDO':'BUSCANDO',
      'PARTIDA':'EM PARTIDA','ESPERANDO':'AGUARDANDO','RESOLVIENDO':'RESOLVENDO',
      'CANCELADA':'CANCELADA','FINALIZADA':'FINALIZADA','DESCONECTADO':'DESCONECTADO',
      'RIVAL DESCONECTADO':'OPONENTE DESCONECTADO',
      'Búsqueda cancelada.':'Busca cancelada.',
      'Movimiento sellado. Esperando al rival…':'Jogada bloqueada. Aguardando o oponente…',
      'Ambos movimientos están sellados. Resolviendo partida…':'Ambas as jogadas estão bloqueadas. Resolvendo a partida…',
      'Ambos movimientos están registrados. Resolviendo partida…':'Ambas as jogadas foram registradas. Resolvendo a partida…',
      'Tu movimiento sigue sellado. Esperando al rival…':'Sua jogada está bloqueada. Aguardando o oponente…',
      'El rival ya selló su movimiento. Elige el tuyo.':'O oponente bloqueou a jogada. Escolha a sua.',
      'Puedes continuar la partida.':'Você pode continuar a partida.',
      'Tu rival volvió a conectarse. La partida continúa.':'O oponente se reconectou. A partida continua.',
      'Ganaste la partida.':'Você venceu a partida.',
      'Esta vez ganó tu rival.':'Desta vez, seu oponente venceu.',
      'Empate: no se modificó el saldo.':'Empate: seu saldo não foi alterado.',
      'Registrando movimiento…':'Registrando jogada…',
      'El servidor todavía no está conectado.':'O servidor ainda não está conectado.',
      'No se pudo iniciar la conexión.':'Não foi possível iniciar a conexão.',
      'No se pudo conectar con el servidor.':'Não foi possível conectar ao servidor.',
      'La sesión no es válida. Vuelve a iniciar sesión.':'Sua sessão é inválida. Entre novamente.',
      'Escribe un correo válido y una contraseña de al menos 6 caracteres.':'Digite um e-mail válido e uma senha com pelo menos 6 caracteres.',
      'Correo o contraseña incorrectos.':'E-mail ou senha incorretos.',
      'Ese correo ya tiene una cuenta.':'Já existe uma conta com esse e-mail.',
      'Usa una contraseña más segura.':'Escolha uma senha mais segura.',
      'Demasiados intentos. Espera un momento.':'Muitas tentativas. Aguarde um momento.',
      'Demasiadas solicitudes. Espera unos segundos.':'Muitas solicitações. Aguarde alguns segundos.',
      'Ya estás en una partida o en cola.':'Você já está em uma partida ou na fila.',
      'No tienes créditos de prueba suficientes.':'Você não tem créditos de teste suficientes.',
      'No se pudo entrar a la cola. Inténtalo de nuevo.':'Não foi possível entrar na fila. Tente novamente.',
      'Movimiento inválido.':'Jogada inválida.',
      'La partida no está disponible.':'A partida não está disponível.',
      'Ya registraste tu movimiento.':'Você já registrou sua jogada.',
      'La partida se canceló. No se modificaron los créditos.':'A partida foi cancelada. Os créditos não foram alterados.',
      'No se pudo liquidar la partida de prueba. Vuelve a la sala.':'Não foi possível finalizar a partida de teste. Volte à sala.'
    }
  };

  const supported = ['es', 'en', 'pt-BR'];
  const originalText = new WeakMap();
  const originalAttributes = new WeakMap();
  let language = 'es';
  let observer;

  function detectLanguage() {
    try {
      const saved = localStorage.getItem('btc-rps-language');
      if (supported.includes(saved)) return saved;
    } catch {}
    const langs = navigator.languages || [navigator.language || 'es'];
    for (const lang of langs) {
      if (/^pt\b|^pt-/i.test(lang)) return 'pt-BR';
      if (/^en\b|^en-/i.test(lang)) return 'en';
      if (/^es\b|^es-/i.test(lang)) return 'es';
    }
    return 'en';
  }

  function t(value) {
    if (typeof value !== 'string') return value;
    if (language === 'es') return value;
    const dict = dictionaries[language] || {};
    if (dict[value]) return dict[value];

    let m = value.match(/^Rival: (.+)\. Elige tu movimiento; no podrás cambiarlo después\.$/);
    if (m) return language === 'en'
      ? `Opponent: ${m[1]}. Choose your move; you cannot change it afterward.`
      : `Oponente: ${m[1]}. Escolha sua jogada; não será possível alterá-la depois.`;

    m = value.match(/^Reconectado\. Rival: (.+)\.$/);
    if (m) return language === 'en'
      ? `Reconnected. Opponent: ${m[1]}.`
      : `Reconectado. Oponente: ${m[1]}.`;

    m = value.match(/^Tu rival perdió la conexión\. La partida se cancelará si no vuelve en 30 segundos\.$/);
    if (m) return language === 'en'
      ? 'Your opponent disconnected. The match will be cancelled if they do not return within 30 seconds.'
      : 'O oponente perdeu a conexão. A partida será cancelada se ele não voltar em 30 segundos.';

    m = value.match(/^(.+) CR$/);
    if (m) return `${m[1]} CR`;
    return value;
  }

  function translateNode(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!originalText.has(node)) originalText.set(node, node.nodeValue || '');
      const source = originalText.get(node);
      const translated = t(source);
      if (node.nodeValue !== translated) node.nodeValue = translated;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.id === 'language-select') return;

    for (const attr of ['placeholder', 'title', 'aria-label']) {
      if (node.hasAttribute(attr)) {
        let attrs = originalAttributes.get(node);
        if (!attrs) {
          attrs = {};
          originalAttributes.set(node, attrs);
        }
        if (!(attr in attrs)) attrs[attr] = node.getAttribute(attr);
        const translated = t(attrs[attr]);
        if (node.getAttribute(attr) !== translated) node.setAttribute(attr, translated);
      }
    }
    for (const child of node.childNodes) translateNode(child);
  }

  function applyLanguage(next, save = true) {
    language = supported.includes(next) ? next : 'en';
    document.documentElement.lang = language;
    if (save) {
      try { localStorage.setItem('btc-rps-language', language); } catch {}
    }
    if (observer) observer.disconnect();
    translateNode(document.body);
    const select = document.getElementById('language-select');
    if (select) select.value = language;
    if (observer) observer.observe(document.body, { childList: true, characterData: true, subtree: true });
    document.dispatchEvent(new CustomEvent('btc-rps-language-changed', { detail: { language } }));
  }

  function init() {
    language = detectLanguage();
    const topRight = document.querySelector('.top-right');
    if (topRight && !document.getElementById('language-select')) {
      const select = document.createElement('select');
      select.id = 'language-select';
      select.setAttribute('aria-label', 'Language / Idioma');
      select.innerHTML = '<option value="es">Español</option><option value="en">English</option><option value="pt-BR">Português (Brasil)</option>';
      select.value = language;
      select.addEventListener('change', () => applyLanguage(select.value));
      topRight.prepend(select);
    }

    applyLanguage(language, false);
    observer = new MutationObserver(records => {
      for (const record of records) {
        if (record.type === 'characterData') translateNode(record.target);
        for (const node of record.addedNodes || []) translateNode(node);
      }
    });
    observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  }

  window.BtcRpsI18n = {
    t,
    get language() { return language; },
    setLanguage: applyLanguage
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
  } else {
    init();
  }
})();
