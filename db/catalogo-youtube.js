// db/catalogo-youtube.js
// Catálogo de recomendações da base de referência da IA (tabela recursos_apoio).
// Músicas e vídeos: SÓ links do YouTube, conferidos pelo oEmbed do YouTube em 17/12/2026
// (todos públicos; músicas de canais oficiais/VEVO sempre que possível).
// O nome da música e do vídeo também vai no texto, para a IA citar o título certo
// em vez de inventar um a partir da URL.
// Carregado no banco por: npm run popular-recomendacoes

const yt = id => `https://www.youtube.com/watch?v=${id}`;

const catalogo = [
  {
    titulo: 'Burnout e esgotamento profissional',
    categoria: 'burnout',
    gatilho: 'esgotado, exausto, sem energia, burnout, não aguento mais o trabalho, cansaço que não passa com descanso',
    dicas: 'O burnout é um esgotamento ligado ao trabalho: cansaço que não passa com o fim de semana, distanciamento e sensação de ineficiência. Reduza o que for possível por alguns dias, proteja o horário de sono e converse com alguém de confiança. Se os sinais durarem semanas, procure um profissional de saúde.',
    livro: 'Sociedade do Cansaço — Byung-Chul Han',
    musica: { nome: 'Weightless — Marconi Union', id: 'UfcAVejslrU' },
    video: { nome: 'Burnout: como reconhecer os sinais? — Drauzio Varella', id: 'Eqjqwrm1mfA' },
    link: { nome: 'Saúde mental — Ministério da Saúde', url: 'https://www.gov.br/saude/pt-br/assuntos/saude-de-a-a-z/s/saude-mental' },
  },
  {
    titulo: 'Sobrecarga: quando o trabalho está adoecendo',
    categoria: 'burnout',
    gatilho: 'muita demanda, sobrecarregado, prazos impossíveis, trabalho me deixando doente, levo trabalho para casa',
    dicas: 'Liste as tarefas da semana e separe o que é urgente do que pode esperar. Leve essa lista para a liderança e negocie prioridades em vez de absorver tudo em silêncio. Pausas curtas a cada 90 minutos ajudam a recuperar a atenção.',
    livro: 'Essencialismo — Greg McKeown',
    musica: { nome: 'Paciência — Lenine', id: 'SWm1uvCRfvA' },
    video: { nome: 'Burnout: o que fazer quando o trabalho está te deixando doente? — Drauzio Varella', id: 'yZfqUgi2UXY' },
  },
  {
    titulo: 'Crise de ansiedade: o que fazer na hora',
    categoria: 'ansiedade',
    gatilho: 'coração disparado, falta de ar, aperto no peito, crise de ansiedade, pânico, tremedeira',
    dicas: 'Na crise, lembre-se: ela é intensa, mas passa. Sente-se, apoie os pés no chão e solte o ar devagar, mais longo que a inspiração. Nomeie em voz baixa o que está sentindo. Se a dor no peito for forte ou diferente do habitual, procure atendimento médico (SAMU 192).',
    livro: 'Mentes Ansiosas — Ana Beatriz Barbosa Silva',
    musica: { nome: 'Clair de Lune — Debussy (Menahem Pressler)', id: '-Bxpm0EmOMU' },
    video: { nome: 'Como controlar uma crise de ansiedade — Drauzio Varella', id: '8YG8HABY25w' },
  },
  {
    titulo: 'Aterramento 5-4-3-2-1 para voltar ao presente',
    categoria: 'ansiedade',
    gatilho: 'mente acelerada, pensamentos que não param, nervoso, preocupado, sensação de perder o controle',
    dicas: 'Use a técnica 5-4-3-2-1: perceba 5 coisas que vê, 4 que pode tocar, 3 sons, 2 cheiros e 1 gosto. Ela tira a atenção dos pensamentos e traz o corpo de volta para o agora.',
    livro: 'Ansiedade: como enfrentar o mal do século — Augusto Cury',
    musica: { nome: 'Gymnopédie No. 1 — Erik Satie', id: 'S-Xm7s9eGxU' },
    video: { nome: 'Como se acalmar durante uma crise de ansiedade — Eurekka', id: 'e3jM6B-SVdU' },
  },
  {
    titulo: 'Respiração para acalmar o corpo',
    categoria: 'ansiedade',
    gatilho: 'tenso, estressado, irritado, preciso me acalmar, respiração curta, nervos à flor da pele',
    dicas: 'Experimente a respiração 4-7-8: inspire pelo nariz contando 4, segure contando 7 e solte pela boca contando 8. Repita quatro vezes. A expiração longa ativa o sistema que desacelera o corpo.',
    livro: 'Atenção Plena — Mark Williams e Danny Penman',
    musica: { nome: 'Spiegel im Spiegel — Arvo Pärt', id: 'TJ6Mzvh3XCc' },
    video: { nome: 'A técnica mais simples e eficaz de relaxamento: respiração — Dr. Paulo Mendes Jr', id: 'kiEmbhvv7Fo' },
  },
  {
    titulo: 'Meditação guiada para preocupações e medo',
    categoria: 'ansiedade',
    gatilho: 'medo do futuro, preocupação constante, angústia, insegurança, não consigo relaxar',
    dicas: 'Reserve 7 minutos em um lugar tranquilo e siga uma meditação guiada. Não é preciso esvaziar a mente: quando um pensamento aparecer, perceba e volte para a respiração, sem se julgar.',
    livro: 'Atenção Plena — Mark Williams e Danny Penman',
    musica: { nome: 'Nuvole Bianche — Ludovico Einaudi', id: 'VUCI-1vIbUo' },
    video: { nome: 'Meditação calma para aliviar preocupações, medo e ansiedade — Raissa Zoccal', id: 'pv-aymg97JM' },
  },
  {
    titulo: 'Insônia e mente acelerada à noite',
    categoria: 'sono',
    gatilho: 'não consigo dormir, insônia, acordo de madrugada, deito e fico pensando, ansiedade noturna',
    dicas: 'Se não dormir em uns 20 minutos, levante, vá para outro cômodo com luz baixa e volte quando sentir sono. Anote as preocupações num papel antes de deitar para "tirá-las da cabeça".',
    livro: 'Por que nós dormimos — Matthew Walker',
    musica: { nome: 'River Flows in You — Yiruma', id: '7maJOI3QMu0' },
    video: { nome: 'Meditação para dormir: relaxamento profundo — Raissa Zoccal', id: '1bxhyjznvk4' },
  },
  {
    titulo: 'Higiene do sono: rotina para dormir melhor',
    categoria: 'sono',
    gatilho: 'durmo mal, sono ruim, acordo cansado, uso celular na cama, horários bagunçados',
    dicas: 'Mantenha horários regulares para deitar e acordar, evite telas e café à noite e deixe o quarto escuro e fresco. A cama deve ser associada ao sono, não ao trabalho.',
    livro: 'Por que nós dormimos — Matthew Walker',
    musica: { nome: 'Som de chuva para dormir (24 horas, tela preta)', id: 'ELY08moRqsw' },
    video: { nome: 'Higiene do sono: como dormir melhor — Saúde da Mente', id: 'FwcjXaXCEWY' },
    link: { nome: 'Instituto do Sono', url: 'https://institutodosono.com' },
  },
  {
    titulo: 'Síndrome do impostor e cobrança excessiva',
    categoria: 'estresse',
    gatilho: 'sinto que sou uma fraude, não sou bom o suficiente, medo de ser descoberto, perfeccionismo, cobrança',
    dicas: 'Anote três entregas recentes que deram certo e o que você fez para isso. A sensação de impostor é comum em pessoas competentes. Troque "tenho que ser perfeito" por "estou aprendendo".',
    livro: 'A coragem de ser imperfeito — Brené Brown',
    musica: { nome: 'Dias de Luta, Dias de Glória — Charlie Brown Jr.', id: '6eEOegzrwJg' },
    video: { nome: 'A síndrome da impostora — Rafa Brites (TEDxSaoPaulo)', id: 'OcclenRW8HA' },
  },
  {
    titulo: 'Autocrítica severa e autocompaixão',
    categoria: 'estresse',
    gatilho: 'me culpo por tudo, sou muito duro comigo, me sinto um fracasso, vergonha, culpa',
    dicas: 'Pergunte-se: "o que eu diria a um amigo nessa situação?" e diga isso a você. Autocompaixão não é acomodação: é tratar os próprios erros com a mesma gentileza que oferecemos aos outros.',
    livro: 'Autocompaixão — Kristin Neff',
    musica: { nome: 'Fix You — Coldplay', id: 'k4V3Mo61fJM' },
    video: { nome: 'Autocompaixão e crítica severa — Terapia Focada nas Emoções Brasil', id: 'tQO37O2aZbQ' },
  },
  {
    titulo: 'Tristeza persistente e desânimo',
    categoria: 'depressao',
    gatilho: 'triste o tempo todo, sem vontade de nada, desanimado, perdi o interesse, vazio, choro fácil',
    dicas: 'Quando a tristeza dura mais de duas semanas e atrapalha a rotina, vale procurar ajuda: a depressão tem tratamento. Comece pequeno, com uma caminhada curta, uma refeição no horário, uma mensagem para alguém querido.',
    livro: 'O Demônio do Meio-Dia — Andrew Solomon',
    musica: { nome: 'Here Comes The Sun — The Beatles', id: 'KQetemT1sWc' },
    video: { nome: 'O que é a "depressão funcional"? — Drauzio Varella', id: 'o9pBYGmMjhA' },
    link: { nome: 'Mapa da Saúde Mental — atendimento gratuito', url: 'https://mapasaudemental.com.br' },
  },
  {
    titulo: 'Preocupação com alguém que está deprimido',
    categoria: 'depressao',
    gatilho: 'meu colega está mal, amigo deprimido, como ajudar alguém, familiar triste, me preocupo com alguém',
    dicas: 'Ofereça escuta sem julgamento e sem pressa de dar conselhos. Incentive a busca por ajuda profissional e se ofereça para acompanhar. Se houver falas sobre não querer viver, não deixe a pessoa sozinha e ligue 188 (CVV).',
    livro: 'O Demônio do Meio-Dia — Andrew Solomon',
    musica: { nome: 'What a Wonderful World — Louis Armstrong', id: 'rBrd_3VMC3c' },
    video: { nome: 'Como ajudar alguém com depressão — Drauzio Varella', id: 'YK70q5eys4k' },
    link: { nome: 'CVV — Centro de Valorização da Vida (ligue 188)', url: 'https://cvv.org.br' },
  },
  {
    titulo: 'Solidão e isolamento',
    categoria: 'solidao',
    gatilho: 'me sinto sozinho, ninguém me entende, isolado, sem amigos, trabalho remoto solitário',
    dicas: 'Escolha uma pessoa e mande uma mensagem simples hoje. Atividades em grupo (esporte, voluntariado, curso) criam vínculos aos poucos. No trabalho remoto, combine conversas por vídeo que não sejam só sobre tarefas.',
    livro: 'Em Busca de Sentido — Viktor Frankl',
    musica: { nome: 'Velha Infância — Tribalistas', id: 'zwqrmEMB0wc' },
    video: { nome: 'O que fazer quando você sentir solidão? — Marcos Lacerda, psicólogo', id: 'O2TxliWDD_0' },
  },
  {
    titulo: 'Luto e perda',
    categoria: 'luto',
    gatilho: 'perdi alguém, morte na família, saudade, luto, perdi meu emprego, fim de relacionamento',
    dicas: 'O luto não tem prazo certo nem forma correta. Permita-se sentir e fale sobre quem ou o que foi perdido. Se a dor impedir o dia a dia por muito tempo, um acompanhamento psicológico pode ajudar.',
    livro: 'A morte é um dia que vale a pena viver — Ana Claudia Quintana Arantes',
    musica: { nome: 'Tocando em Frente — Almir Sater', id: 'SWtjTkixv5M' },
    video: { nome: 'O luto faz parte da vida, mas é preciso atenção — Drauzio Varella', id: 'fuokNDYNWQ4' },
  },
  {
    titulo: 'Procrastinação e falta de foco',
    categoria: 'foco',
    gatilho: 'não consigo me concentrar, procrastinando, deixo tudo para depois, distraído, sem foco',
    dicas: 'Divida a tarefa em um primeiro passo de 5 minutos e comece só por ele. Use blocos de 25 minutos de foco com 5 de pausa (técnica Pomodoro) e deixe o celular em outro cômodo.',
    livro: 'Hábitos Atômicos — James Clear',
    musica: { nome: '1 A.M Study Session [lofi hip hop] — Lofi Girl', id: 'lTRiuFIWV54' },
    video: { nome: 'Como parar de procrastinar? — Ciência Todo Dia', id: 'WIS3PzNJEdU' },
  },
  {
    titulo: 'Limites no trabalho e dificuldade de dizer não',
    categoria: 'limites',
    gatilho: 'não consigo dizer não, mensagens fora do horário, home office invade a vida, sempre disponível, abusam de mim',
    dicas: 'Defina um horário para encerrar o expediente e desative notificações depois dele. Para recusar, use frases claras e gentis: "agora não consigo, posso ver isso amanhã às 10h". Limite saudável protege você e a qualidade do trabalho.',
    livro: 'Comunicação Não-Violenta — Marshall B. Rosenberg',
    musica: { nome: 'O Sol — Vitor Kley', id: 'YVJijQIualA' },
    video: { nome: 'Como impor limites no trabalho? 7 dicas práticas — Paula Boarin', id: 'pJquyCQes_s' },
  },
  {
    titulo: 'Assédio moral no trabalho',
    categoria: 'assedio',
    gatilho: 'chefe me humilha, sou perseguido, gritam comigo, me isolam no trabalho, assédio, ambiente tóxico',
    dicas: 'Humilhações repetidas, isolamento proposital e cobranças abusivas podem ser assédio moral. Anote datas, situações e testemunhas e guarde mensagens. Procure o RH, a ouvidoria, o sindicato ou o Ministério Público do Trabalho.',
    livro: 'Assédio Moral: a violência perversa no cotidiano — Marie-France Hirigoyen',
    musica: { nome: 'Andar com Fé — Gilberto Gil e Caetano Veloso', id: 'MxPsWzSh6Lg' },
    video: { nome: 'Assédio moral: o que é e o que fazer? — Tribunal Superior do Trabalho', id: 'WMZwlZmCXY0' },
    link: { nome: 'Assédio moral — Tribunal Superior do Trabalho', url: 'https://www.tst.jus.br/assedio-moral' },
  },
  {
    titulo: 'Corpo tenso: pausa ativa e alongamento',
    categoria: 'pausa',
    gatilho: 'dor nas costas, pescoço travado, muito tempo sentado, corpo tenso, cansaço físico no trabalho',
    dicas: 'A cada hora, levante, beba água e alongue pescoço, ombros e costas por 2 a 5 minutos. Movimentar o corpo também alivia a tensão emocional acumulada.',
    livro: 'Trabalho Focado — Cal Newport',
    musica: { nome: "Don't Worry Be Happy — Bobby McFerrin", id: 'd-diB65scQU' },
    video: { nome: 'Sessão de Ginástica Laboral — SESI', id: 'JtboAE6rQXc' },
  },
  {
    titulo: 'Atenção plena para começar',
    categoria: 'mindfulness',
    gatilho: 'quero aprender a meditar, viver no automático, desconectado, preciso desacelerar, piloto automático',
    dicas: 'Atenção plena é notar o momento presente sem julgamento. Comece com uma atividade do dia (o café, o banho, a caminhada) e faça-a prestando atenção aos sentidos.',
    livro: 'Atenção Plena — Mark Williams e Danny Penman',
    musica: { nome: 'Three Little Birds — Bob Marley & The Wailers', id: 'HNBCVM4KbUM' },
    video: { nome: 'Prática de Mindfulness para Iniciantes — Revolução Mindfulness', id: 'hn3J-d44r94' },
  },
  {
    titulo: 'Buscar ajuda profissional pelo SUS',
    categoria: 'ajuda',
    gatilho: 'preciso de psicólogo, não tenho dinheiro para terapia, onde buscar ajuda, tratamento gratuito, quero me tratar',
    dicas: 'A porta de entrada no SUS é a Unidade Básica de Saúde (UBS) do seu bairro. De lá, você pode ser encaminhado a um CAPS ou a atendimento psicológico. Clínicas-escola de universidades também atendem de graça ou a preço social.',
    livro: 'Em Busca de Sentido — Viktor Frankl',
    musica: { nome: 'Trem-Bala — Ana Vilela', id: 'sWhy1VcvvgY' },
    video: { nome: 'Como conseguir tratamento para ansiedade no SUS? — Drauzio Varella', id: '13_x9TZIOQg' },
    link: { nome: 'Mapa da Saúde Mental — atendimento gratuito', url: 'https://mapasaudemental.com.br' },
  },
];

// Monta a linha da tabela. As URLs aparecem no texto também, para a IA poder citá-las.
function paraLinha(item) {
  const musicaUrl = yt(item.musica.id);
  const videoUrl = yt(item.video.id);
  const partes = [
    item.dicas,
    `Música: ${item.musica.nome} (${musicaUrl})`,
    `Vídeo: ${item.video.nome} (${videoUrl})`,
    `Livro: ${item.livro}`,
  ];
  if (item.link) partes.push(`Link: ${item.link.nome} (${item.link.url})`);
  return {
    titulo: item.titulo,
    categoria: item.categoria,
    gatilho: item.gatilho,
    conteudo: partes.join('\n'),
    musica_url: musicaUrl,
    video_url: videoUrl,
  };
}

module.exports = { catalogo, paraLinha };
