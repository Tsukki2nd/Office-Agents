// Scripted office banter (Taglish, mild). Exposes window.OfficeLife.
// Everything is local: no AI calls, no tokens. Add your own lines freely.
// Conversation turns are [who, text]; who is 'A' (starter) or 'B' (responder).
// Tokens: {A} {B} names, {fa}/{fb} favorite food, {ga}/{gb} game, {ha}/{hb} hobby.
(function () {
  const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

  // Avoid repeating anything said in the last ~40 picks.
  const recent = [];
  function fresh(arr) {
    const pool = arr.filter((x) => !recent.includes(x));
    const c = (pool.length ? pool : arr)[Math.floor(Math.random() * (pool.length ? pool : arr).length)];
    recent.push(c); if (recent.length > 40) recent.shift();
    return c;
  }

  const HUMORS = ['dad', 'deadpan', 'hype', 'dramatic'];
  const FOODS = ['sisig', 'adobo', 'halo-halo', 'ramen', 'pizza', 'sinigang', 'fried chicken', 'milk tea', 'tapsilog', 'lechon kawali', 'kare-kare', 'pancit', 'siomai', 'bibimbap', 'tacos', 'burger', 'bulalo', 'ube ice cream'];
  const GAMES = ['Mario Kart', 'Tekken', 'Street Fighter', 'Tetris', 'Pac-Man', 'Dota', 'Mobile Legends', 'Minecraft', 'Valorant', 'Zelda', 'Stardew Valley', 'chess'];
  const HOBBIES = ['pag-bike', 'pagluluto', 'K-drama marathon', 'gym (minsan)', 'pag-gitara', 'pagtulog', 'photography', 'pag-hiking', 'pagpupuyat', 'pagtatanim', 'pag-drawing', 'pag-jogging'];

  function persona(name) {
    const h = hash(name);
    return { name, humor: HUMORS[h % 4], food: FOODS[(h >> 3) % FOODS.length], game: GAMES[(h >> 7) % GAMES.length], hobby: HOBBIES[(h >> 11) % HOBBIES.length] };
  }

  // ---------- thoughts (spoken out loud in a cloud bubble) ----------
  const THOUGHTS = {
    desk: [
      'Ang bilis ng oras ngayon.', 'Anong ulam mamaya?', 'I love working here!', 'Sana walang bug today.', 'Kape muna siguro...',
      'Wala pang task? Okay lang.', 'Bakit ang lamig ng aircon?', 'Ang sarap tumambay dito.', 'Inaantok na ako pero 10AM pa lang.',
      'Dapat ba akong mag-stretch?', 'Ang ganda ng monitor ko today.', 'Nakalimutan ko na ba mag-save?', 'Ctrl+S, Ctrl+S, Ctrl+S.',
      'Sana may libreng meryenda mamaya.', 'May bagong update ba? Wala? Okay.', 'Ang tahimik. Parang suspicious.', 'Kailan ba ang sweldo?',
      'Dapat mag-water break na ako.', 'Ang cute ng keyboard ko.', 'Isa pang tab at mag-crash na to.', 'Naalala ko, may utang pala akong reply.',
      'Ang gaan ng pakiramdam ngayon.', 'Sino kaya mag-aaya mag-lunch?', 'Mag-clean up ako ng desktop. Someday.', 'Bakit parang ang bilis ng oras kapag may deadline?',
    ],
    coffee: [
      'Ang bango ng kape!', 'Kailangan ko to.', 'Isa pa. Last na talaga.', 'Decaf? Hindi ko kilala yan.', 'Kape is life.', 'Sino nagpa-ubos ng creamer?',
      'Dalawang sugar o tatlo?', 'Ang init! Hipan muna.', 'Kape ang nagtatakbo sa akin.', 'Espresso shot, tiwala sa proseso.', 'Sana walang pila.',
      'Ang sarap ng amoy ng umaga.', 'Pang-ilang cup ko na to? Hindi ko na binibilang.', 'Latte art? Pwede na yung blob.', 'Ang ingay ng machine pero okay lang.',
      'Mas masarap pa to kaysa sa Monday.', 'Kape muna bago mag-isip.', 'Ayan, humming na ang machine.',
    ],
    arcade: [
      'Isa pang round!', 'Ayan na, high score!', 'Bakit ang lag nito?!', 'Sige, last credit na.', 'Ang daya ng boss level!', 'Game na game ako!',
      'Papatalo ba ako? Hindi!', 'Combo! Combo! Combo!', 'Naubusan na ako ng lives.', 'Sino nag-record ng top score na yan?', 'Konting galaw pa, kaya ko to.',
      'Ang bilis ng daliri ko ngayon.', 'Bakit laging ako ang unang namamatay?', 'Pang-champion na ang diskarte ko.', 'Ayoko na. Isa pa.', 'Easy lang to. Joke, mahirap.',
      'Nakakaadik talaga to.', 'Hindi ako galit, intense lang.', 'Level 2 na! Level 2 na!', 'Ang ganda ng pixel art nito.',
    ],
    pool: [
      'Bank shot, tiwala lang.', 'Ang hirap ng anggulo.', 'Ako na mag-break!', 'Swerte lang yan.', 'Chill lang, pool lang to.', 'Konting spin pa.',
      'Wala pa akong na-pocket. Okay lang.', 'Ang linis ng felt, ang sarap.', 'Sana hindi mag-scratch.', 'Calculated ito. Hindi talaga.', 'Ang bola, ayaw sumunod.',
      'Eight ball, huwag kang mag-pocket ngayon.', 'Parang physics class pero masaya.', 'Napakadali sa pelikula, bakit dito ang hirap?',
    ],
    relax: [
      'Ang lambot...', 'Five minutes lang, promise.', 'Pwede na ba akong matulog?', 'Ang sarap ng upo na to.', 'Break time is the best time.', 'Mamaya na ang trabaho.',
      'Sana hindi na ako makatayo.', 'Ang ganda ng view ng kisame.', 'Tahimik lang ako dito, ha.', 'Parang ulap ang upuan na to.', 'Huminga, mag-relax, ulitin.',
      'Magandang spot para mag-isip. O matulog.', 'Wala nang mas sasarap pa sa pahinga.', 'Isa pang minuto, tapos tatayo na ako.', 'Ang gaan ng mood ko ngayon.',
      'Sana may unan din.', 'Bahala na si bukas.', 'Wala munang notification, please.', 'Ang peaceful ng lugar na to.', 'Pwede bang dito na ako tumira?',
    ],
    music: [
      'Ayos tong kanta!', 'Sino pumili ng playlist na to?', 'Sumasabay na ako sa chorus.', 'Throwback Friday ba ngayon?', 'Ang ganda ng jukebox, vintage vibes.',
      'Taasan natin ng konti.', 'Request ko yung classic.', 'Parang may concert dito.', 'Sana may sayawan.', 'Hindi ko alam yung lyrics pero confident ako.',
      'Ang sarap pakinggan habang nagpapahinga.', 'Isa pang kanta tapos balik trabaho.',
    ],
    snack: [
      'Meryenda time!', 'Ang sarap nito ha.', 'Bukas na ang diet.', 'May natira pa kaya?', 'Libre ba to?', 'Konti lang kukunin ko. Promise.',
      'Chichirya o tinapay? Parehas.', 'Ang crunch, sobrang satisfying.', 'Sino nag-stock nito? Salamat!', 'Parang pang-reward sa sarili.', 'Isang kagat pa.',
      'Mas masarap kapag walang nakakakita.', 'Sana may sawsawan.', 'Hindi ako gutom, nag-e-explore lang ako.',
    ],
  };

  // ---------- conversations ----------
  const JOKES = [
    [['A', 'Alam mo ba bakit takot ang computer sa bug?'], ['B', 'Ano?'], ['A', 'Kasi nagka-crash siya sa takot!'], ['B', 'HAHA. Grabe, ang corny.']],
    [['A', 'Bakit laging malungkot ang calculator?'], ['B', 'Bakit?'], ['A', 'Kasi lahat ng problema niya, siya ang inaasahan.'], ['B', 'Aray. Valid.']],
    [['A', 'Ano sabi ng WiFi sa laptop?'], ['B', 'Ano?'], ['A', 'Wala, na-disconnect na kami.'], ['B', 'Ouch, relatable.']],
    [['A', 'Knock knock!'], ['B', 'Sino yan?'], ['A', 'Deadline.'], ['B', 'Deadline who?'], ['A', 'Exactly, wala pa tayong deadline. Chill!']],
    [['A', 'Bakit hindi nagtitiwala ang programmer sa hagdan?'], ['B', 'Bakit nga?'], ['A', 'Kasi puro steps, walang logic.'], ['B', 'Sige na nga, tawa na ako.']],
    [['A', 'Ano pagkakaiba ng coffee at Monday?'], ['B', 'Ano?'], ['A', 'Pareho mong kailangan, pero isa lang ang masarap.'], ['B', 'Totoo. Totoo!']],
    [['A', 'Bakit nag-gym ang server?'], ['B', 'Bakit?'], ['A', 'Para mag-improve ang uptime niya.'], ['B', 'Pwede na yan, 6/10.']],
    [['A', 'Nag-commit ako kanina ng "final".'], ['B', 'Tapos?'], ['A', 'Ngayon final_v2_FINAL na.'], ['B', 'Haha, lahat tayo dumaan jan.']],
    [['A', 'May joke ako tungkol sa UDP.'], ['B', 'Sige, ano?'], ['A', 'Hindi ko sure kung makakarating sa iyo.'], ['B', 'Ay grabe, nakarating naman.']],
    [['A', 'Bakit ang pusa magaling mag-QA?'], ['B', 'Bakit?'], ['A', 'Kasi lagi niyang hinahanap ang bug sa ilalim ng mesa.'], ['B', 'Ang weird pero okay.']],
    [['A', 'Ano ang paboritong inumin ng developer?'], ['B', 'Kape?'], ['A', 'Java! Pero minsan Python na lang, mas madali.'], ['B', 'Hahaha, ang tanda ng joke na to.']],
    [['A', 'Sabi ng boss, "Think outside the box."'], ['B', 'Tapos?'], ['A', 'Nag-work from home ako.'], ['B', 'Genius move.']],
    [['A', 'Bakit hindi pwedeng mag-secret ang keyboard?'], ['B', 'Bakit?'], ['A', 'Kasi lagi siyang may nag-e-enter.'], ['B', 'Aray ko, ang sakit sa tenga.']],
    [['A', 'Ano sabi ng isang bit sa isa pang bit?'], ['B', 'Ano?'], ['A', 'Magkita tayo sa byte!'], ['B', 'Ang corny pero tumawa ako.']],
    [['A', 'Bakit pumayat ang database?'], ['B', 'Bakit?'], ['A', 'Nag-normalize siya.'], ['B', 'Nerd joke. Approved.']],
    [['A', 'Ano ang paboritong musika ng programmer?'], ['B', 'Ano?'], ['A', 'Algo-rhythm.'], ['B', 'Hindi ko alam kung matatawa o aalis.']],
    [['A', 'Bakit laging cold ang developer?'], ['B', 'Bakit?'], ['A', 'Kasi lagi siyang may Windows na nakabukas.'], ['B', 'Binuksan mo pa talaga ang bintana.']],
    [['A', 'Magkano ang bayad sa bug?'], ['B', 'Magkano?'], ['A', 'Libre, kasama sa package.'], ['B', 'Haha, kaya pala marami.']],
    [['A', 'Ano sabi ng cloud sa developer?'], ['B', 'Ano?'], ['A', 'Wag mo akong i-depend, may outage ako minsan.'], ['B', 'Totoo yan, ouch.']],
    [['A', 'Bakit nahulog sa hagdan ang developer?'], ['B', 'Bakit?'], ['A', 'Kasi walang step sa tutorial.'], ['B', 'Ang tindi ng hugot.']],
    [['A', 'Alam mo ba ang paboritong ulam ng tester?'], ['B', 'Ano?'], ['A', 'Bug-oong!'], ['B', 'Hindi na ako makakain nang tahimik.']],
    [['A', 'Ano ang tawag sa robot na laging nagpapa-late?'], ['B', 'Ano?'], ['A', 'Bot-ak.'], ['B', 'Pass. Pero tumawa pa rin.']],
    [['A', 'Bakit hindi tumatawa ang mga firewall?'], ['B', 'Bakit?'], ['A', 'Kasi lagi nilang blina-block ang good vibes.'], ['B', 'Allow mo na lang yan.']],
    [['A', 'Ano ang paboritong pang-ulam ng backend dev?'], ['B', 'Ano?'], ['A', 'API-nit na manok.'], ['B', 'Lumala na yan, ha.']],
    [['A', 'Tanong: bakit mahilig mag-meeting ang manager?'], ['B', 'Bakit?'], ['A', 'Kasi iba ang meaning ng "sync" sa kanila.'], ['B', 'Pwede naman sana email.']],
    [['A', 'Sabi ng intern, "Boss, naka-fix na ako."'], ['B', 'Tapos?'], ['A', 'Nag-break na ang production.'], ['B', 'Classic intern moment.']],
    [['A', 'Ano ang sabi ng tatay na programmer sa anak?'], ['B', 'Ano?'], ['A', '"Anak, magpa-pull ka muna bago mag-push sa buhay."'], ['B', 'Ang lalim, sobra.']],
    [['A', 'Bakit laging puyat ang developer?'], ['B', 'Bakit?'], ['A', 'Kasi may loop siyang hindi matapos.'], ['B', 'Break; muna.']],
    [['A', 'Bakit magaling sumayaw ang CSS?'], ['B', 'Bakit?'], ['A', 'Kasi maraming transitions.'], ['B', 'Sige, pasado na.']],
    [['A', 'Ano ang pinakapaboritong sport ng developer?'], ['B', 'Ano?'], ['A', 'Debugging! Ang daming runs, walang panalo.'], ['B', 'Haha, may punto ka.']],
  ];

  const STORIES = [
    [['A', 'Kahapon nakalimutan kong i-save, tatlong oras na trabaho nawala.'], ['B', 'Hala, seryoso?! Anong ginawa mo?'], ['A', 'Umiyak muna, tapos inulit ko. Mas maganda pa nga ang kinalabasan.'], ['B', 'Plot twist, thank you, trauma.']],
    [['A', 'May nakita akong ipis sa pantry kanina.'], ['B', 'Ay hindi! Malaki ba?'], ['A', 'Sapat para magbigay ng performance review.'], ['B', 'Ewww. Ililipat ko na lang ng kape sa ibang floor.']],
    [['A', 'Napanaginipan ko, nag-deploy ako sa Friday.'], ['B', 'Nightmare yan!'], ['A', 'Oo, tapos nagising ako, Friday nga talaga.'], ['B', 'Uy, huwag mo gawin yan!']],
    [['A', 'Nung bata ako, akala ko nasa loob ng TV ang mga tao.'], ['B', 'Haha, ako akala ko may maliit na tao sa radyo.'], ['A', 'Same energy tayo.'], ['B', 'Core memory unlocked.']],
    [['A', 'Nag-order ako ng "small" milk tea kahapon.'], ['B', 'Tapos?'], ['A', 'Mas malaki pa sa ulo ko.'], ['B', 'Kaya pala ang hyper mo ngayon.']],
    [['A', 'Naligaw ako kanina papunta sa banyo.'], ['B', 'Sa office na ito? Ang liit lang nito!'], ['A', 'Hindi ko alam, may stairs kasi.'], ['B', 'Ay oo, ang gulo ng layout.']],
    [['A', 'Tumawag si Mama, tinanong kung ano raw trabaho ko.'], ['B', 'Anong sinabi mo?'], ['A', '"Nag-aayos ng computer." Hindi ko na ine-explain.'], ['B', 'Same! Safe answer yan.']],
    [['A', 'Kagabi puro Netflix lang ako, tapos 3AM na.'], ['B', 'Isa pang episode lang, diba?'], ['A', 'Eksakto. Ngayon zombie mode ako.'], ['B', 'Kape ka na ulit.']],
    [['A', 'Nag-commute ako kanina, sobrang traffic.'], ['B', 'Gaano katagal?'], ['A', 'Sapat para marinig ko na ang buong playlist ko. Dalawang beses.'], ['B', 'Ang sakit sa ulo. Buti may office na ganito.']],
    [['A', 'Nakita ko kanina yung dating classmate ko sa jeep.'], ['B', 'Nag-usap kayo?'], ['A', 'Nagkunwari akong may kausap sa phone.'], ['B', 'Legend. Ginawa ko rin yan.']],
    [['A', 'Nag-try ako magluto kahapon.'], ['B', 'Ano naging resulta?'], ['A', 'Nag-alarm ang smoke detector, tapos nag-order na lang ako.'], ['B', 'Practical. Hindi ka nag-sayang ng oras.']],
    [['A', 'Naka-sali ako sa group chat na hindi ko alam ang purpose.'], ['B', 'Ilan ang members?'], ['A', 'Mahigit 50. Wala namang nag-uusap.'], ['B', 'Mute at forget. Yan ang secret.']],
    [['A', 'Nag-update ng laptop ko sa gitna ng meeting.'], ['B', 'Hala! Nakakahiya yun.'], ['A', 'Sabi ko na lang "technical difficulty."'], ['B', 'Classic. Ang galing ng palusot mo.']],
    [['A', 'Nanaginip ako na nakatira ako sa loob ng arcade.'], ['B', 'Ang saya naman!'], ['A', 'Oo, pero walang barya ang lahat ng machine.'], ['B', 'Edi nightmare pa rin.']],
    [['A', 'Kahapon, may kumakatok pala sa pinto, hindi ko narinig.'], ['B', 'Sino ba yun?'], ['A', 'Delivery rider. Malamig na yung pagkain.'], ['B', 'Sayang! Pero kainin mo pa rin.']],
    [['A', 'Nag-try ako mag-gym kahapon.'], ['B', 'Ay wow, proud ako sa yo!'], ['A', 'Nag-sign up lang ako. Hindi pa pumunta.'], ['B', 'Step one: tapos na. Step two: pending.']],
    [['A', 'Ang weird ng nangyari kanina, nag-auto-correct ang phone ko ng pangalan ni boss.'], ['B', 'Ano naging pangalan niya?'], ['A', 'Hindi ko sasabihin. Pero hindi maganda.'], ['B', 'Ay ayoko nang malaman, baka matawa ako.']],
    [['A', 'Nag-try akong i-organize ang desk ko.'], ['B', 'Anong nangyari?'], ['A', 'Mas magulo na ngayon, pero organized chaos na.'], ['B', 'Mas bagay sa iyo yan.']],
    [['A', 'Nagising ako na may 99 notifications.'], ['B', 'Importante ba?'], ['A', 'Wala. Puro promo.'], ['B', 'Delete all. Mas maaga kang gigising sa totoong buhay.']],
    [['A', 'Natapon ang kape ko sa keyboard kanina.'], ['B', 'Hala! Gumagana pa?'], ['A', 'Oo, pero sticky na ang letter E.'], ['B', 'Hindi na ako magtataka kung may typo ka lagi.']],
    [['A', 'Nanood ako ng cooking video kagabi.'], ['B', 'Tapos nagluto ka?'], ['A', 'Hindi. Nag-order lang ako ng {fa}.'], ['B', 'Mas masarap pa rin ang pagkain ng iba.']],
  ];

  const FAVS = [
    [['A', 'Ano ba paborito mong kainin?'], ['B', 'Syempre {fb}. Ikaw?'], ['A', '{fa} pa rin ako, walang kupas.'], ['B', 'Good choice, libre mo ako minsan.']],
    [['A', 'Nakapag-{ha} ka na ba this week?'], ['B', 'Hindi pa, busy. Ako {hb} lang tuwing weekend.'], ['A', 'Aba, mas masaya nga yan.'], ['B', 'Sama ka minsan!']],
    [['A', 'Laro tayo ng {ga} mamaya?'], ['B', 'Sige, pero {gb} ang gusto ko.'], ['A', 'Ang daya, ikaw lang magaling dun.'], ['B', 'Edi mag-practice ka.']],
    [['A', 'Ano ang ginagawa mo kapag walang pasok?'], ['B', 'Madalas {hb}. Ikaw?'], ['A', '{ha}, tapos tulog.'], ['B', 'Perfect weekend yan.']],
    [['A', 'Kung isang ulam lang for the rest of your life?'], ['B', '{fb}, walang duda. Ikaw?'], ['A', '{fa}. Hindi ako magsasawa.'], ['B', 'Ako rin pala, pero iba pa rin ang {fb}.']],
    [['A', 'Anong laro ang pinaka-nag-adik ka?'], ['B', '{gb}. Sobra. Hindi na ako natutulog dati.'], ['A', 'Ako naman {ga}.'], ['B', 'Sana mag-tournament tayo dito.']],
    [['A', '{B}, ano pinaka-paborito mong kanta?'], ['B', 'Hindi ko mapili, depende sa mood.'], ['A', 'Ako rin. Pero lagi akong bumabalik sa classic.'], ['B', 'Ay oo, comfort songs.']],
    [['A', 'May natutunan ka bang bago kamakailan?'], ['B', 'Nag-try ako ng {hb}. Mahirap pero masaya.'], ['A', 'Nice! Baka subukan ko rin.'], ['B', 'Sabihan kita kapag mag-start ako.']],
    [['A', 'Ano ba ang comfort food mo?'], ['B', '{fb}, laging {fb}.'], ['A', 'Ako {fa} kapag malungkot.'], ['B', 'Dapat may {fa} at {fb} night tayo.']],
    [['A', 'Mas gusto mo ba ang umaga o gabi?'], ['B', 'Gabi. Mas tahimik at mas productive.'], ['A', 'Ako umaga. Mas mabango ang kape.'], ['B', 'Okay, pareho pa ring may kape.']],
  ];

  const GRIPES = [
    [['A', 'Bakit ang tagal mag-load ng build natin?'], ['B', 'Baka umiinom din ng kape yung server.'], ['A', 'Ako rin gusto ko ng break.'], ['B', 'Then break time na.']],
    [['A', 'Ang daming meeting kahapon.'], ['B', 'Pwede naman sana i-email lang.'], ['A', 'Ang sabi ng meeting na to, pwede sana email.'], ['B', 'Haha, touche.']],
    [['A', 'Sino nag-iwan ng maruming mug sa sink?'], ['B', 'Hindi ako, suspect ako pero hindi ako.'], ['A', 'Ang sus naman.'], ['B', 'Okay, ako nga. Huhugasan ko na.']],
    [['A', 'Bakit ang daming tabs na nakabukas sa browser ko?'], ['B', 'Ilan ba?'], ['A', '47. Hindi ko alam saan galing ang kalahati.'], ['B', 'Close all at magsimula ulit. Parang reboot ng buhay.']],
    [['A', 'Ang bagal ng internet ngayon.'], ['B', 'Baka may nag-download ng pelikula.'], ['A', 'Hindi ako yun, promise.'], ['B', 'Ang defensive mo, ha.']],
    [['A', 'Ang init dito sa may bintana.'], ['B', 'Lumipat ka dun sa aircon.'], ['A', 'Mas malamig nga pero wala namang socket.'], ['B', 'Tradeoffs ng buhay.']],
    [['A', 'Ayoko ng Monday.'], ['B', 'Walang may gusto ng Monday.'], ['A', 'Bakit pa kasi sila nag-imbento ng Monday?'], ['B', 'Para ma-appreciate natin ang Friday.']],
    [['A', 'Nawawala yung charger ko.'], ['B', 'Tingnan mo sa ilalim ng mesa.'], ['A', 'Nandun nga. Paano mo nalaman?'], ['B', 'Dahil ako rin laging naghahanap dun.']],
    [['A', 'Ang daming email sa inbox ko.'], ['B', 'Ilan ang unread?'], ['A', '1,284. Hindi ko na binibilang.'], ['B', 'Mark all as read. Libre ang peace of mind.']],
    [['A', 'Bakit laging puno ang pila sa coffee machine?'], ['B', 'Kasi lahat tayo gustong magising.'], ['A', 'Sana magdagdag sila ng isa pa.'], ['B', 'Mag-suggest tayo kay boss.']],
  ];

  const SMALL = [
    [['A', 'Uy, kumusta?'], ['B', 'Ayos lang, buhay pa. Ikaw?'], ['A', 'Same. Buhay pa rin.'], ['B', 'Yan ang goal.']],
    [['A', 'Ang ganda ng office natin noh?'], ['B', 'Oo nga, may arcade pa!'], ['A', 'Kaya hindi ako umuuwi.'], ['B', 'Uwi ka rin, magalit ang pamilya.']],
    [['A', 'Grabe, ang bilis ng linggo.'], ['B', 'Parang kahapon lang Monday.'], ['A', 'Time flies when you are procrastinating.'], ['B', 'Wow, deep.']],
    [['A', 'Kumain ka na ba?'], ['B', 'Hindi pa. Ikaw?'], ['A', 'Hindi pa rin. Sabay tayo mamaya?'], ['B', 'Sige, ako pipili ng lugar.']],
    [['A', 'Ang saya ng team natin, no?'], ['B', 'Oo, walang toxic.'], ['A', 'Except yung coffee machine, minsan nag-ba-bug.'], ['B', 'Haha, kahit sila may personality.']],
    [['A', 'May plano ka ba this weekend?'], ['B', 'Wala pa. Baka {hb} lang.'], ['A', 'Ayos yan. Ako baka matutulog buong araw.'], ['B', 'Mas matalino ang plano mo.']],
    [['A', 'Nakita mo ba yung bagong poster sa pantry?'], ['B', 'Yung "Wash your mug"?'], ['A', 'Oo. Para kanino kaya yun?'], ['B', 'Hindi ako magsasabi ng pangalan.']],
    [['A', '{B}, salamat nga pala kahapon.'], ['B', 'Para saan?'], ['A', 'Sa tulong mo. Hindi ko na-finish nang wala ka.'], ['B', 'Wala yun. Libre mo na lang ako ng kape.']],
    [['A', 'Ano pinakamaganda sa trabaho natin?'], ['B', 'Yung walang commute. Dito lang tayo.'], ['A', 'Oo nga, ang gaan sa pakiramdam.'], ['B', 'Dapat laging ganito.']],
    [['A', 'Ang tahimik ngayon, ano?'], ['B', 'Oo, parang bagyo bago ang deadline.'], ['A', 'Wag mo namang sabihin yan.'], ['B', 'Sorry, narinig ko lang sa pelikula.']],
    [['A', 'Nakakatuwa yung bean bags, ano?'], ['B', 'Oo, pero baka hindi na ako makabangon.'], ['A', 'Hindi naman masama yun.'], ['B', 'Sige, subukan natin mamaya.']],
    [['A', 'Alam mo, ang galing mo kanina.'], ['B', 'Talaga? Ano ginawa ko?'], ['A', 'Wala. Gusto ko lang bumati.'], ['B', 'Thanks! Ikaw din, ang galing mo.']],
  ];

  // Debates: light, silly arguments.
  const DEBATES = [
    [['A', 'Pwede bang pagtalunan natin: pineapple sa pizza?'], ['B', 'Sino ba may sabing masama? Masarap kaya.'], ['A', 'Hindi ko in-expect yan. Sige na nga, bibigyan kita ng chance.'], ['B', 'Isang slice lang, makikita mo.']],
    [['A', 'Mas maganda ba ang tabs o spaces?'], ['B', 'Hindi ako sasagot, baka mag-away tayo.'], ['A', 'Spaces ako. Pero hindi ako mapilit.'], ['B', 'Ako tabs. At okay lang tayo.']],
    [['A', 'Dark mode o light mode?'], ['B', 'Dark mode. Mahal ko ang mata ko.'], ['A', 'Light mode ako. Mas klaro.'], ['B', 'Edi tuloy ang buhay, magkaiba tayo.']],
    [['A', 'Tanong: kape o tsaa?'], ['B', 'Kape, siyempre.'], ['A', 'Tsaa. Mas nakaka-relax.'], ['B', 'Pero hindi nito ako gigisingin.']],
    [['A', 'Aso o pusa?'], ['B', 'Aso. Mas loyal.'], ['A', 'Pusa. Mas independent, parang ako.'], ['B', 'Pareho silang cute, tama na ang away.']],
    [['A', 'Mas masarap ba ang {fa} o {fb}?'], ['B', 'Siyempre {fb}. Walang tatalo dun.'], ['A', 'Kontra ako. {fa} ang hari.'], ['B', 'Sige, bukas dalhin natin pareho.']],
  ];

  // Reaction line depends on the reactor's humor (appended after jokes sometimes).
  const REACT = {
    dad: ['Pang-dad joke level! Approved.', 'May ganyan din ako, next time.', 'Dad joke certified. Pang-tatay talaga.', 'Ay, may bagong material ako para sa family reunion.'],
    deadpan: ['...Ha. Ha.', 'Tumawa ako. Sa loob.', 'Nakakatawa. Sa isip ko.', 'Okay. Noted. Mild amusement.'],
    hype: ['SOBRANG TAWA KO! Isa pa!', 'LEGENDARY! Pang-hall of fame!', 'AHAHAHA! Sige pa, isa pa!', 'Grabe! Ang galing, ang galing!'],
    dramatic: ['*hawak sa dibdib* Hindi ako okay.', 'Ang husay mo, nasasaktan ako.', 'Nanginginig ako sa tawa. Pakiusap, itigil mo na.', 'Pumikit ako sa sobrang galing. Ayoko na.'],
  };

  const GREET = [
    'Uy, kumusta ang trabaho?', 'Kamusta kayo dito?', 'Good job, team!', 'Kape tayo mamaya?', 'Walang problema dito, diba?', 'Ang sipag mo ha!',
    'Nagbibilang lang ako ng ulo. Joke!', 'Sino may bagong update?', 'Okay lang ba ang lahat?', 'Ang bango ng kape dito, ha.', 'Kumain na ba kayo?',
    'Paikot-ikot lang ako. Wag kayong kabahan.', 'Mukhang productive tayo ngayon!', 'Kailangan mo ba ng tulong?', 'Proud ako sa inyo, serious.',
  ];
  const GREET_REPLY = [
    'Okay lang boss!', 'Ayos naman po!', 'Buhay pa, boss.', 'Kape ang secret ko.', 'Thanks, boss!', 'Tuloy lang po!', 'Konting tiis lang po, malapit na.',
    'Salamat sa pagdaan, boss!', 'Walang problema dito!', 'Good vibes lang po.', 'Nag-iisip lang po. Productively.',
  ];
  const GOODBYE = ['Sige, may gagawin pa ako!', 'Balik muna ako, ha!', 'Uy, trabaho na!', 'Usap tayo ulit mamaya!', 'Sandali, tinatawag na ako!', 'Hanggang sa susunod!', 'Bye muna, may deadline!'];
  // Said when a task arrives and they rush back to their desk.
  const RUSH = ['May task! Takbo!', 'Hala, trabaho na!', 'Sandali lang, may dumating!', 'Game na! Balik na ako!', 'Heto na, heto na!', 'Boss, papunta na ako!'];

  function fill(text, a, b) {
    return text.replace(/\{fa\}/g, a.food).replace(/\{fb\}/g, b.food).replace(/\{ga\}/g, a.game).replace(/\{gb\}/g, b.game)
      .replace(/\{ha\}/g, a.hobby).replace(/\{hb\}/g, b.hobby).replace(/\{A\}/g, a.name || '').replace(/\{B\}/g, b.name || '');
  }

  // Returns [{who: 'A'|'B', text}] for two personas.
  function script(pa, pb) {
    const bank = fresh([JOKES, JOKES, STORIES, STORIES, FAVS, GRIPES, SMALL, DEBATES]);
    const turns = fresh(bank).map(([who, text]) => ({ who, text: fill(text, pa, pb) }));
    if (bank === JOKES && Math.random() < 0.6) turns.push({ who: 'A', text: fresh(REACT[pa.humor]) });
    return turns;
  }

  window.OfficeLife = {
    persona,
    thought: (kind) => fresh(THOUGHTS[kind] || THOUGHTS.desk),
    script,
    greet: () => fresh(GREET),
    greetReply: () => fresh(GREET_REPLY),
    goodbye: () => fresh(GOODBYE),
    rush: () => fresh(RUSH),
  };
})();
