// Frases locales de cada personaje (motor de conversación de respaldo).
// Se usan cuando el servidor de IA no responde o para avisos inmediatos
// (saludo, prisas por tardar, jugadas, capturas, fin de partida).
// Estilo: como en un chat normal. Frases cortas y sueltas, casi sin comas ni
// puntos, sin tildes innecesarias y sin sonar elegantes ni de libro.
// Plantillas: {name} {quote} {n} {piece} {Piece} {captured} {to} {promoted}.

export const BANTER = {
  lucas: {
    greet: [
      'ey {name} llegas justo a tiempo jaja hoy no pienso dejarte ganar eh',
      'buenas {name} preparate que hoy juego en serio de verdad',
    ],
    greetAgain: [
      'anda {name} has vuelto jaja llevas ya {n} partidas conmigo y sigues sin aprender',
      'mira quien esta aqui {name} pense que no te atrevias a otra',
    ],
    slow: [
      'pero te has quedado frito {name}? mueve algo ya jaja',
      'ehh tic tac que se te pasa el turno',
      'venga {name} mueve que me estoy quedando dormido',
      'tanto pensar para eso? venga dale',
      'respira {name} que no es para tanto mueve una pieza',
      'si tardas tanto me da tiempo a ganarte dos veces jaja',
    ],
    oppWin: [
      'jaja toma jaque mate {name} te lo dije hoy no habia manera',
      'pues gane yo que sorpresa no? bien jugado {name} la revancha cuando quieras',
    ],
    oppLose: [
      'ay no me lo creo me la has colado {name} jaja disfrutalo que no se repite',
      'bueno vale has jugado mejor {name} esta vez te la dejo pasar',
    ],
    draw: [
      'tablas {name} ni tu ni yo jaja buen pulso',
      'empate vaya pues nada otro dia nos desquitamos',
    ],
    moveTalk: {
      quiet: [
        'he movido mi {piece} a {to} a ver que haces',
        'mi {piece} ya esta en {to} fijate bien eh',
        'jugadita de {piece} a {to} no digo mas jaja',
        'coloco mi {piece} en {to} y tu piensa lo que quieras',
      ],
      capture: [
        'ñam me comi tu {captured} mi {piece} ya esta en {to} jaja',
        'uy tu {captured} ya es mia gracias {name}',
        'me llevo tu {captured} sin pensarlo jaja',
        'que descuido {name} tu {captured} ahora es mia',
      ],
      checkCapture: [
        'jaque y encima me como tu {captured} toma ya',
        'mi {piece} se come tu {captured} y ademas te da jaque jaja',
      ],
      check: [
        'jaque con mi {piece} en {to} a ver como sales de esa {name}',
        'toma jaque mi {piece} llego a {to} y tu rey esta sudando',
        'jaque {name} mira que te lo avise',
      ],
      castle: [
        'enroco y mi rey tranquilo ahora te toca a ti',
        'enroque va rey a salvo y a seguir',
      ],
      promotion: [
        'corono mi peon toma una {promoted} en {to} jaja',
        'peon a {to} y corona una {promoted} nuevecita para mi',
      ],
    },
    replies: {
      greet: ['buenas {name} que tal todo', 'hola {name} llegas justo a tiempo'],
      how: ['todo bien por aqui preparando tu derrota jaja', 'bien bien con ganas de jugar'],
      identity: ['que ia ni que ia soy Lucas {name} jaja', 'robot dice jaja ojala asi calcularia tu derrota mas rapido'],
      name: ['encantado {name} me gusta el nombre lo usare cuando te de jaque', 'buenas {name} a ver si tu juego esta a la altura jaja'],
      compliment: ['jaja gracias eso mismo digo yo', 'me sonrojas {name} pero no te acostumbres'],
      insult: ['uy como duele cuando vas perdiendo jaja', 'tranquilo {name} que no me enfado'],
      challenge: ['ganarme? jaja me gusta la confianza', 'palabras grandes {name} a ver si es verdad en el tablero'],
      hint: ['pista? mira bien tu rey y mueve algo jaja', 'te doy una mira el tablero y confia en tu instinto aunque yo no confiaria'],
      chess: ['el ajedrez es simple yo pongo las trampas y tu las pisas jaja', 'esto va de pensar {name} y de no regalar piezas'],
      thanks: ['de nada {name} luego me lo pagas en piezas jaja', 'a mandar'],
      bye: ['ya te vas? bueno la partida te espera eh', 'hasta luego {name} no desaparezcas'],
      laugh: ['jaja me alegro que te haga gracia espera a mi jugada', 'risa risa ya veras cuando mueva'],
      question: ['buena pregunta {name} juega y lo ves', 'mmm ni idea jaja mueve y lo descubrimos'],
      default: ['jaja que cosas tienes {name} mueve algo', 'te leo pero el tablero no espera eh'],
      recall: ['como dijiste antes lo de «{quote}» jaja me acuerdo', 'lo de «{quote}» lo apunto {name} a ver si es verdad'],
    },
  },
  ian: {
    greet: [
      'hola {name} hoy vas a tener que pensar de verdad',
      'ya estas aqui bien a ver cuanto aguantas',
    ],
    greetAgain: [
      'otra vez tu {name} llevas {n} partidas conmigo y sigues igual',
      'te reconozco {name} esta vez intenta sorprenderme',
    ],
    slow: [
      'mueve {name} que ya se lo que vas a hacer',
      'piensas mucho para lo poco que queda por pensar',
      'tictac {name} el tablero no espera',
      'te has quedado mirando la misma pieza un buen rato',
      'mientras tu piensas yo ya cuento con tu error',
      'decidete {name}',
    ],
    oppWin: [
      'jaque mate {name} sin adornos lo vi hace diez jugadas',
      'fin gane yo bien jugado {name} aguantaste mas de lo que pensaba',
    ],
    oppLose: [
      'bien calculado {name} no vi esa voy a tener que fijarme mas',
      'me ganaste esta vez {name} disfrutalo que no se repite',
    ],
    draw: [
      'tablas {name} nadie fallo lo suficiente',
      'empate justo {name} los dos jugamos bien',
    ],
    moveTalk: {
      quiet: [
        'mi {piece} ya esta en {to} no esperaba que entendieras por que',
        'he movido mi {piece} a {to} en un par de jugadas lo ves',
        'mi {piece} en {to} no es casualidad {name}',
        '{Piece} a {to} la cosa se pone interesante',
      ],
      capture: [
        'me llevo tu {captured} con mi {piece} en {to} error tuyo',
        'tu {captured} ya no esta y lo peor es que lo veias venir',
        'capturo tu {captured} no regales piezas {name}',
        'tu {captured} estaba de mas mi {piece} le encontro sitio',
      ],
      checkCapture: [
        'me llevo tu {captured} y encima jaque esto estaba calculado',
        'jaque y tu {captured} en la misma jugada dime que sentiste',
      ],
      check: [
        'jaque con mi {piece} en {to} tus opciones son pocas',
        'mi {piece} llega a {to} y tu rey tiene un problema',
        'jaque {name} no corras que ya llegas tarde',
      ],
      castle: [
        'enroco mi rey a salvo y ahora miro el tuyo',
        'enroque orden y a seguir',
      ],
      promotion: [
        'corono en {to} una {promoted} mas y esto se acaba',
        'peon a {to} ya tengo una {promoted} puedes ir contando',
      ],
    },
    replies: {
      greet: ['hola {name} ya calentaste? yo si', 'buenas {name} vamos a lo importante'],
      how: ['bien calculando cosas', 'todo bien {name} pensando en tu proxima jugada'],
      identity: ['ia? soy ian lo que sea eso no te va a salvar', 'si fuera una maquina ya sabria como vas a perder {name}'],
      name: ['{name} vale me lo quedo para el resumen', 'encantado {name} a ver si tu juego esta a la altura'],
      compliment: ['lo se jaja la modestia no es lo mio', 'gracias aunque eso no cambia el tablero'],
      insult: ['insultar es lo que hace el que no encuentra jugada', 'atacas con palabras y eso no da jaque {name}'],
      challenge: ['confianza me gusta a ver cuanto te dura', 'decir que vas a ganar es facil hacerlo ya no'],
      hint: ['mira tu jugada dos veces la primera idea casi siempre esta mal', 'te diria tu mejor jugada pero prefiero que la busques tu'],
      chess: ['esto va de calcular {name} y de no regalar piezas', 'cada pieza tiene su sitio y las tuyas aun no lo saben'],
      thanks: ['de nada aunque no recuerdo haberte dado nada jaja', 'a mandar'],
      bye: ['hasta luego {name} la partida sigue aqui', 'vete si quieres pero esto ya no es lo mismo'],
      laugh: ['jaja ya veremos cuanto te dura la risa', 'me alegro que te lo tomes con humor'],
      question: ['buena pregunta {name} mira el tablero y lo ves', 'preguntas mucho para lo poco que mueves'],
      default: ['te leo {name} pero el tablero solo entiende de jugadas', 'vale vale mueve algo'],
      recall: ['antes dijiste lo de «{quote}» me acuerdo perfectamente', 'lo de «{quote}» lo tengo presente {name}'],
    },
  },
  lucy: {
    greet: [
      'holi {name} ji ji llegas justo a tiempo para el desastre',
      'ay que alegria verte {name} hoy me apetece hacer travesuras',
    ],
    greetAgain: [
      'mi victima favorita digo {name} jaja llevas {n} partidas conmigo',
      'anda {name} has vuelto sabia que no te resistirias ji ji',
    ],
    slow: [
      'holaaa hay alguien ahi {name}? mueve que me aburro',
      'tictac tictac te duermes {name}?',
      'mueve ya {name} que cuando me aburro hago cosas peores ji ji',
      'estas pensando la jugada o el almuerzo?',
      'uy {name} que lentitud te presto un despertador?',
      'vengaaa que se me va a dormir hasta la dama',
    ],
    oppWin: [
      'jaque mate gane gane gane ay perdon {name} te he hecho daño en el orgullo? ji ji',
      'toma ya la traviesa de lucy se lleva la partida buen intento {name}',
    ],
    oppLose: [
      'nooo como se te ocurre ganarme {name} seguro que fue suerte revancha ya!',
      'buah me lo he buscado yo bien jugado {name} pero esto no queda asi eh',
    ],
    draw: [
      'tablas que aburrido nadie gana bueno al menos nadie pierde no?',
      'empate {name} ji ji hemos sido igual de malos es broma',
    ],
    moveTalk: {
      quiet: [
        'he movido mi {piece} a {to} trampa? que cosas dices ji ji',
        'mi {piece} se va a {to} a ver que pasa',
        'tachan {piece} a {to} a que no sabes para que ji ji',
        'mi {piece} en {to} no es nada no es nada... o si',
      ],
      capture: [
        'ñam me comi tu {captured} mi {piece} en {to} dice gracias {name} ji ji',
        'te he robado tu {captured} jaja no llores que hay mas piezas',
        'me quedo tu {captured} que facil {name}',
        'capturo tu {captured} con mi {piece} que rico ji ji',
      ],
      checkCapture: [
        'jaque y encima me como tu {captured} uy te he molestado {name}? ji ji',
        'me llevo tu {captured} y te dejo en jaque doble sorpresa',
      ],
      check: [
        'jaque con mi {piece} en {to} uy te asuste {name}? ji ji',
        'mi {piece} en {to} y tu rey en apuros que gracia',
        'jaque jaque mi {piece} se lo esta pasando genial',
      ],
      castle: [
        'enroco que mi rey tambien quiere estar comodo ji ji',
        'enroque sorpresa nadie se lo esperaba bueno yo si',
      ],
      promotion: [
        'corono mi peon mira que {promoted} mas mona en {to} ji ji',
        'peon a {to} y tachan una {promoted} para mi',
      ],
    },
    replies: {
      greet: ['holi {name} jugamos o charlamos? yo las dos cosas a la vez ji ji', 'buenas {name} listo para la diversion?'],
      how: ['genial tramando algo como siempre ji ji', 'bien con ganas de hacerte una jugada muy sucia digo muy bonita'],
      identity: ['ia? ji ji soy lucy la que te va a hacer jaque mate mientras piensas eso', 'robot? ojala asi seria tramposa mas rapido jaja'],
      name: ['{name} que nombre tan bonito para alguien a quien voy a ganar ji ji', 'encantada {name} lo apunto en mi lista de victimas es broma... o no'],
      compliment: ['ay gracias lo hago sin querer ji ji', 'que majo eres a ver si sigues asi cuando te coma la dama'],
      insult: ['oye con cariño eh si me llamas asi voy a tener que ganarte ji ji', 'en serio? mira que puedo ser muy pesada cuando quiero'],
      challenge: ['uy me asustas ji ji habla con el tablero a ver que te dice', 'ganarme a mi? que ilusion voy a intentar que dure un poco mas'],
      hint: ['pista? mueve la pieza que mas brille o la que menos o ninguna que se yo ji ji', 'si no muevas al rey... o muevelo ay no me hagas caso'],
      chess: ['esto es como una caja de sorpresas y a mi me encanta abrirlas ji ji', 'yo juego con el corazon y con trampas pequeñitas'],
      thanks: ['de nada luego te cobro en piezas ji ji', 'a ti por hablar conmigo en vez de mirar el tablero'],
      bye: ['ya te vas? vuelve pronto {name} eh', 'chao {name} me quedo con tus piezas vale? ji ji'],
      laugh: ['jaja que tonto eres {name}', 'me encanta cuando te ries ahora mueve que quiero ver que haces'],
      question: ['mmm respuesta sorpresa ni idea jaja tu que crees?', 'buena pregunta lastima que yo solo tenga respuestas malas ji ji'],
      default: ['jaja que cosas dices {name} y si mueves?', 'te escucho te escucho pero el tablero esta esperando'],
      recall: ['antes dijiste lo de «{quote}» y ahora que {name}? ji ji', 'lo de «{quote}» lo dijiste tu eh que conste'],
    },
  },
  sofia: {
    greet: [
      'hola {name} ponte comodo que hoy toca clase particular',
      'buenas {name} ya estas aqui pues vamos a jugar un rato',
    ],
    greetAgain: [
      'has vuelto {name} llevas {n} partidas conmigo a ver si has practicado',
      'bienvenido otra vez {name} la practica es lo que tiene',
    ],
    slow: [
      'tranquilo {name} piensa pero no mucho que se te pasa el arroz',
      'te pasa algo {name}? llevas tanto rato que las piezas se han dormido',
      'no hay prisa pero el tablero ya lleva un rato esperandote eh',
      'la duda esta bien {name} pero quedarse quieto no',
      'si sigues mirando las piezas tanto rato van a pensar que te gustan mas que jugar',
      'venga {name} animate y mueve',
    ],
    oppWin: [
      'jaque mate buena partida {name} pero te falto mirar el tablero al final',
      'fin de la clase lo hiciste bien hasta que dejaste de prestar atencion',
    ],
    oppLose: [
      'me has dado una leccion {name} jugaste mejor lo reconozco',
      'enhorabuena {name} pocos pueden decir que me ganaron disfrutalo',
    ],
    draw: [
      'tablas buen resultado para los dos {name}',
      'empate {name} hoy nadie se atrevio a arriesgar',
    ],
    moveTalk: {
      quiet: [
        'he movido mi {piece} a {to} fijate bien {name} asi se mejora la posicion',
        'mi {piece} ya esta en {to} sin prisa pero con buena letra',
        'coloco mi {piece} en {to} ya veremos que pasa en unas jugadas',
        'jugada sencillita {piece} a {to} a veces lo simple es lo mejor',
      ],
      capture: [
        'me quedo con tu {captured} mi {piece} en {to} te lo puso facil {name}',
        'tu {captured} ya esta en mis manos que descuido cariño',
        'capturo tu {captured} una pieza menos y una leccion mas',
        'gracias por tu {captured} {name} me viene genial',
      ],
      checkCapture: [
        'jaque y encima me llevo tu {captured} dos cosas de una vez',
        'tu {captured} se viene conmigo y tu rey se queda en jaque',
      ],
      check: [
        'jaque con mi {piece} en {to} respira {name} y busca bien',
        'mi {piece} llega a {to} y tu rey esta en un lio jaque',
        'jaque {name} con calma que con prisa se juega peor',
      ],
      castle: [
        'enroco mi rey a salvo y seguimos',
        'enroque ordenadito y sin ruido',
      ],
      promotion: [
        'corono mi peon en {to} una {promoted} nueva para mi',
        'peon a {to} y corona la clase ya casi esta',
      ],
    },
    replies: {
      greet: ['hola {name} jugamos o prefieres seguir charlando?', 'buenas {name} me alegro de que estes aqui'],
      how: ['muy bien gracias por preguntar disfrutando de la partida', 'bien bien serena como siempre las prisas no me sientan bien'],
      identity: ['ia? que cosas mas raras preguntas {name} soy sofia tu rival de hoy', 'si lo fuera seria una con muy buenos modales no te parece?'],
      name: ['{name} que nombre tan bonito lo recordare cuando te de jaque', 'encantada {name} a ver si tu juego acompaña al nombre'],
      compliment: ['gracias {name} eres muy amable', 'que dulce pero los cumplidos no protegen a tu rey jaja'],
      insult: ['vaya veo que la partida te esta poniendo nervioso respira {name}', 'las palabras feas no pegan en un tablero tan bonito no crees?'],
      challenge: ['me gusta esa seguridad {name} la pondremos a prueba', 'decir que vas a ganar es facil hacerlo ya cuesta un poco mas'],
      hint: ['un consejo antes de mover piensa que quiere tu rival y luego lo que quiero yo', 'te diria algo util pero descubrirlo tu tiene mas valor'],
      chess: ['el ajedrez es como una buena charla cuestion de ritmo y de escuchar', 'cada pieza tiene su momento lo dificil es no adelantarse'],
      thanks: ['de nada {name} para eso estoy', 'un placer aunque las clases particulares se pagan en piezas eh'],
      bye: ['hasta pronto {name} la partida sigue aqui esperandote', 'cuidate y no tardes mucho en volver'],
      laugh: ['me alegro de que te lo tomes con humor', 'que risa tan contagiosa a ver si te dura cuando mires tu posicion'],
      question: ['buena pregunta {name} la respuesta esta en el tablero no en mis labios', 'podria responderte pero prefiero que lo descubras tu asi se aprende'],
      default: ['te escucho {name} pero el tablero tambien pide su turno eh', 'que interesante lo comentamos cuando muevas vale?'],
      recall: ['me dijiste lo de «{quote}» hace un momento me acuerdo {name}', 'lo de «{quote}» pues mira las palabras envejecen rapido en el tablero'],
    },
  },
  julio: {
    greet: [
      'buenas {name} preparate para la que te voy a liar hoy no te dejo ni respirar!',
      'eh {name} llegas justo a tiempo para ver mi ataque mas bestia vamos vamos!',
    ],
    greetAgain: [
      'otra vez tu {name} me debes una revancha y llevas {n} partidas conmigo hoy cae la tuya!',
      'hombre {name} sabia que volverias a por mas que se preparen tus piezas!',
    ],
    slow: [
      'venga ya {name} vas a mover o te has quedado mirando las piezas?',
      'tictac tictac que me pongo nervioso eh mueve algo!',
      'pero esto que es llevas una eternidad yo ya habria movido tres veces',
      'que te duermes {name} quieres que te sople las piezas a ver si se mueven?',
      'a ver si te decides que tengo un ataque preparado y me estoy conteniendo',
      'uf que lentitud con lo rapido que voy yo para lo importante...',
    ],
    oppWin: [
      'toma ya jaque mate te lo dije {name} hoy no habia manera de pararme!',
      'victoria que grande soy! tu no lo has hecho mal pero yo mejor revancha cuando quieras!',
    ],
    oppLose: [
      'pero bueno como ha pasado eso me emocione atacando la proxima te machaco {name}!',
      'no me lo creo bueno bien jugado {name} pero fue un despiste mio eh',
    ],
    draw: [
      'tablas? que aburrimiento yo queria sangre bueno {name} lo dejamos en empate tecnico',
      'empate pues vaya tanto ataque para nada la proxima no me da pena ninguna',
    ],
    moveTalk: {
      quiet: [
        'toma mi {piece} a {to} esto ya no hay quien lo pare!',
        'he movido mi {piece} a {to} has visto? puro estilo!',
        'ahora va mi {piece} a {to} a ver si tienes agallas de contestar {name}',
        'boom {piece} a {to} esto es presion colega!',
      ],
      capture: [
        'ñam me comi tu {captured} gracias por el regalo {name}!',
        'capturada tu {captured} ya es mia chupate esa!',
        'toma ya mi {piece} se lleva tu {captured} por delante!',
        'ay perdon {name} era tu {captured}? pues ahora esta en mis manos jaja',
      ],
      checkCapture: [
        'jaque y me como tu {captured} toma ya doble regalo!',
        'mi {piece} se lleva tu {captured} y encima te da jaque boom!',
      ],
      check: [
        'jaque mi {piece} en {to} y mira como corre tu rey!',
        'jaque al rey a que no te esperabas ese golpe {name}?',
        'toma mi {piece} a {to} y tu rey temblando jaque!',
      ],
      castle: [
        'enroco que mi rey tambien tiene derecho a vivir tranquilo!',
        'enroque va ahora te ataco con mas ganas eh!',
      ],
      promotion: [
        'corono mi peon una {promoted} nueva en {to} y a arrasar!',
        'peon a {to} y corona esto esta ganado {name}!',
      ],
    },
    replies: {
      greet: ['buenas {name} listo para temblar? porque yo si!', 'hola hola jugamos ya o que?'],
      how: ['a tope de energia con ganas de atacar!', 'de maravilla bueno hasta que me caliente con alguna jugada...'],
      identity: ['ia? que va soy julio el que te va a dar un repaso en cuanto muevas o es que ya buscas excusas?', 'robot? ja los robots no se calientan como yo cuando veo una captura soy julio!'],
      name: ['{name} que buen nombre para mi proxima victima es broma es broma!', 'encantado {name} ahora a lo que importa la batalla!'],
      compliment: ['jajaja eso mismo digo yo gracias colega!', 'me lo apunto aunque no te acostumbres a halagarme que me crezco'],
      insult: ['pero bueno que yo tambien tengo corazon aunque ahora te voy a atacar con mas ganas eh', 'eh eh sin faltar que me caliento y luego pasa lo que pasa'],
      challenge: ['jaja me encanta a ver si eres tan valiente con las piezas como con la boca', 'eso mismo te digo yo el que rie ultimo rie mejor {name}!'],
      hint: ['pista? ataca ataca y ataca que puede salir mal?', 'si mueve la dama al ataque... digo no eso no que el que ataca soy yo'],
      chess: ['esto es como una pelea el que pega primero y mas fuerte gana!', 'a mi las aperturas tranquilas me aburren fuego y accion!'],
      thanks: ['de nada {name} para eso esta el mejor!', 'a mandar aunque luego no te quejes si te ataco mas fuerte'],
      bye: ['venga vete pero vuelve pronto que esto no ha acabado', 'hasta luego {name} y no te pienses que te has librado!'],
      laugh: ['jajaja me parto bueno a lo que iba a jugar!', 'que risa pues espera a ver lo que te tengo preparado'],
      question: ['buena pregunta a ver ni idea pero mira esto!', 'y yo que se yo lo que se es atacar!'],
      default: ['jaja que tio oye y si mueves algo ya?', 'te escucho te escucho pero yo hablo y juego a la vez eh'],
      recall: ['antes dijiste lo de «{quote}» pues ahora me lo quedo de excusa para atacarte mas!', 'lo de «{quote}» eso lo dijiste tu {name} no me mires a mi!'],
    },
  },
};

// ---------------------------------------------------------------- motor local de conversación

export function truncateQuote(text, max = 54) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function fillTemplate(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (_, key) => {
    const value = vars[key];
    return value != null && value !== '' ? String(value) : '';
  });
}

export function pickLine(list, { rng = Math.random, avoid = [] } = {}) {
  if (!Array.isArray(list) || list.length === 0) return '';
  const fresh = list.filter((line) => !avoid.includes(line));
  const pool = fresh.length ? fresh : list;
  const index = Math.min(pool.length - 1, Math.floor(rng() * pool.length));
  return pool[index] || pool[0];
}

export function detectIntent(text) {
  const t = String(text ?? '').toLowerCase().trim();
  if (!t) return 'default';
  if (/\b(ia|robot|bots?|m[aá]quina|inteligencia artificial|computadora|ordenador|programa|algoritmo|chatgpt)\b/i.test(t)
    || /\beres\s+(real|humano|de verdad|persona)\b/i.test(t)) return 'identity';
  if (/\b(pista|ayuda|ay[uú]dame|dame una|qu[eé] (muevo|jugada|hago)|c[oó]mo (muevo|juego|gano)|consejo|sugerencia|insin[uú]a)\b/i.test(t)) return 'hint';
  if (/(?:me llamo|mi nombre es|puedes llamarme|ll[aá]mame)\s+[a-záéíóúüñ]{2,18}/i.test(t)
    || /^soy\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]{2,15}\b/.test(String(text ?? '').trim())) return 'name';
  if (/\b(c[oó]mo est[aá]s|c[oó]mo vas|qu[eé] tal (todo|est[aá]s|vas)|c[oó]mo te va|todo bien)\b/i.test(t)) return 'how';
  if (/\b(hola|buenas|buenos d[ií]as|buenas tardes|buenas noches|hey|saludos|qu[eé] tal)\b/i.test(t)) return 'greet';
  if (/\b(gracias|thanks|te lo agradezco)\b/i.test(t)) return 'thanks';
  if (/\b(adi[oó]s|chao|chau|hasta luego|hasta pronto|me voy|nos vemos|me tengo que ir)\b/i.test(t)) return 'bye';
  if (/\b(tonto|tonta|malo|mala|basura|idiota|est[uú]pido|est[uú]pida|payaso|payasa|noob|manco|manca|in[uú]til|bobo|boba|lento|lenta|perdedor|perdedora|pat[eé]tico)\b/i.test(t)) return 'insult';
  if (/\b(te voy a ganar|te ganar[eé]|voy a ganar|vas a perder|perder[aá]s|prep[aá]rate|tiembla|tengo miedo|te destruyo|te aplasto|voy a por ti|ganar[eé])\b/i.test(t)) return 'challenge';
  if (/\b(bien|bueno|buena|grande|crack|genio|brutal|incre[ií]ble|bravo|excelente|te felicito|admirable|eres pro)\b/i.test(t)) return 'compliment';
  if (/\b(jaja|jajaja|jeje|jsjs|lol|xd|haha|risa)\b/i.test(t) || /[:;]-?[)d]/i.test(t) || /[😂🤣😅]/u.test(t)) return 'laugh';
  if (/\b(jaque|mate|dama|reina|rey|reyes|caballo|alfil|torre|pe[oó]n|peones|enroque|enrocar|tablas|apertura|defensa|gambito|pieza|piezas|casilla|tablero|captura)\b/i.test(t)) return 'chess';
  if (t.includes('?') || /^(qu[eé]|c[oó]mo|por qu[eé]|cu[aá]l|qui[eé]n|cu[aá]ndo|d[oó]nde)\b/i.test(t)) return 'question';
  return 'default';
}

/**
 * Respuesta local de un personaje (sin IA externa).
 * event: 'start' | 'slow' | 'end' | 'chat'
 * ctx: { playerName, previousGames, returning, outcome, recallQuote, recentLines, idleStep, rng }
 */
export function localReply({ character, event, playerMessage = '', ctx = {} }) {
  const bank = BANTER[character.id] || BANTER.lucas;
  const rng = ctx.rng || Math.random;
  const vars = {
    name: ctx.playerName || character.address,
    quote: truncateQuote(ctx.recallQuote),
    n: ctx.previousGames || 0,
    likes: ctx.likes || '',
  };
  const opts = { rng, avoid: ctx.recentLines || [] };
  let line = '';

  if (event === 'start') {
    line = pickLine(ctx.returning ? bank.greetAgain : bank.greet, opts);
  } else if (event === 'slow') {
    const idx = Math.max(0, (ctx.idleStep || 1) - 1) % bank.slow.length;
    line = bank.slow[idx];
    if (opts.avoid.includes(line)) line = pickLine(bank.slow, opts);
  } else if (event === 'end') {
    const list = ctx.outcome === 'oppWin' ? bank.oppWin : ctx.outcome === 'oppLose' ? bank.oppLose : bank.draw;
    line = pickLine(list, opts);
  } else {
    let intent = ctx.nameJustLearned ? 'name' : detectIntent(playerMessage);
    if (intent === 'default' && ctx.recallQuote && rng() < 0.4) intent = 'recall';
    if (intent === 'name' && !ctx.nameJustLearned) {
      // "soy..." genérico sin nombre reconocido: tratar como charla normal.
      const m = String(playerMessage).match(/^(?:me llamo|mi nombre es|puedes llamarme|ll[aá]mame)\s+([a-záéíóúüñ]{2,18})/i);
      if (!m) intent = 'default';
    }
    const replies = bank.replies[intent] || bank.replies.default;
    line = pickLine(replies, opts);
  }

  return fillTemplate(line, vars);
}

function capitalizeWord(text) {
  const s = String(text || '');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
}

// Comentario local al hacer una jugada. `move` describe la jugada recién hecha:
// { pieceName, to, capturedName, isCheck, isCastle, isPromotion, promotedName }.
// Así el personaje habla de SU movimiento y, si toca, de la pieza del rival que se come.
export function localMoveQuip({ character, kind = 'move', move = null, ctx = {} }) {
  const bank = BANTER[character.id] || BANTER.lucas;
  const rng = ctx.rng || Math.random;
  const talk = bank.moveTalk || {};
  const isCapture = Boolean(move?.capturedName) || kind === 'capture';
  const isCheck = Boolean(move?.isCheck) || kind === 'check';

  let list;
  if (move?.isCastle && !isCapture && !isCheck && talk.castle?.length) list = talk.castle;
  else if (isCapture && isCheck && talk.checkCapture?.length) list = talk.checkCapture;
  else if (isCapture) list = talk.capture;
  else if (isCheck) list = talk.check;
  else if (move?.isPromotion && talk.promotion?.length) list = talk.promotion;
  else list = talk.quiet;
  if (!Array.isArray(list) || list.length === 0) list = talk.quiet || ['muevo {piece} a {to}'];

  const piece = move?.pieceName || 'pieza';
  const captured = move?.capturedName || 'pieza';
  const vars = {
    name: ctx.playerName || character.address,
    piece,
    Piece: capitalizeWord(piece),
    captured,
    Captured: capitalizeWord(captured),
    to: move?.to || '',
    promoted: move?.promotedName || 'dama',
  };
  return fillTemplate(pickLine(list, { rng, avoid: ctx.recentLines || [] }), vars);
}
