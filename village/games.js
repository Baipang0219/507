(() => {
  const dialog = document.getElementById('games-dialog');
  const board = document.getElementById('game-board');
  const actions = document.getElementById('game-actions');
  const message = document.getElementById('game-message');
  const tabs = [...document.querySelectorAll('[data-game]')];
  const definitions = {
    trail: {title:'初雪寻迹', chapter:'01 / THE FIRST SNOW', stage:0, instruction:'记住村民的路标：松树 → 屋顶 → 松树 → 屋顶。每个路口选对方向，沿脚印找到村民。'},
    flakes: {title:'接住雪花', chapter:'02 / SNOWFALL', stage:1, instruction:'先记住图鉴的排列，再按顺序点击雪花。随时可以重新查看图鉴。'},
    snowman: {title:'堆雪人', chapter:'02 / SNOWFALL', stage:1, instruction:'观察雪团大小，按大、中、小的顺序选出三个雪球，再装饰雪人。'},
    lights: {title:'雪夜点灯', chapter:'02 / SNOWFALL', stage:1, instruction:'每次点窗户，它和相邻的窗户都会切换亮灭。想办法让五扇窗同时亮起。'},
    thaw: {title:'雪融寻春', chapter:'03 / THE THAW', stage:2, instruction:'拨开雪堆寻找相同的春日礼物。一次翻开两处，找出全部四对。'}
  };
  const initialState = {
    trail: () => ({steps:0, feedback:''}),
    flakes: () => ({caught:[], feedback:'', showClue:true}),
    snowman: () => ({balls:0, scarf:'', arms:false, feedback:''}),
    lights: () => ({lit:[false,false,false,false,false], moves:0}),
    thaw: () => ({found:[], open:[]})
  };
  const state = Object.fromEntries(Object.entries(initialState).map(([key,make]) => [key,make()]));
  const flakeSymbols = ['❄','❅','❆','✳','✻'];
  const flakeOrder = [0,2,4,1,3];
  const spring = ['🌱','✿','💧','🌼'];
  const springNames = ['小草','野花','溪水','迎春花'];
  const patchTypes = [0,2,1,3,2,0,3,1];
  const trailRoute = ['tree','roof','tree','roof'];
  let game = 'trail';

  function selectGame(name) {
    game = name;
    const info = definitions[name];
    tabs.forEach(tab => tab.setAttribute('aria-pressed',String(tab.dataset.game === name)));
    document.getElementById('game-title').textContent = info.title;
    document.getElementById('game-chapter').textContent = info.chapter;
    document.getElementById('game-instruction').textContent = info.instruction;
    document.dispatchEvent(new CustomEvent('snow-game-stage',{detail:info.stage}));
    render();
  }
  function render() {
    const s = state[game];
    board.className = 'game-board';
    actions.innerHTML = '';
    if (game === 'trail') {
      board.innerHTML = `<div class="trail-home" aria-hidden="true">⌂ <span>村民</span></div>
        <div class="trail-walker" style="left:${[8,24,40,56,72][s.steps]}%" aria-hidden="true">🚶</div>
        <div class="trail-path" aria-hidden="true">${'👣 '.repeat(s.steps)}</div>
        ${s.steps < 4 ? `<div class="trail-choices">
          <button data-track="tree">🌲 松树方向</button>
          <button data-track="roof">⌂ 屋顶方向</button>
        </div>` : ''}`;
      message.textContent = s.steps === 4 ? '找到村民了！她说：“雪一下，回家的路就更亮了。”' :
        s.feedback || `路口 ${s.steps+1} / 4：看看路标，选择下一步。`;
    } else if (game === 'flakes') {
      const positions = [[8,18],[27,43],[45,13],[64,39],[81,17]];
      board.innerHTML = s.showClue ? `<div class="flake-clue"><span>雪花图鉴 · 记住顺序</span><strong>❄ → ❆ → ✻ → ❅ → ✳</strong></div>` :
        positions.map(([x,y],i) => s.caught.includes(i) ? '' :
          `<button class="catch-flake" style="left:${x}%;top:${y}%;animation-delay:-${i*.45}s" data-flake="${i}" aria-label="雪花 ${flakeSymbols[i]}">${flakeSymbols[i]}</button>`
        ).join('') + `<div class="flake-album" aria-label="图鉴已收集 ${s.caught.length} 种雪花">${s.caught.map(i=>flakeSymbols[i]).join(' ') || '· · · · ·'}</div>`;
      actions.innerHTML = `<button data-action="clue">${s.showClue?'开始收集':'查看图鉴'}</button>`;
      message.textContent = s.caught.length === 5 ? '五种雪花按顺序归入图鉴，雪花里的冬日故事被点亮了。' :
        s.showClue ? '准备好了就开始收集，不限时间。' : s.feedback || `图鉴 ${s.caught.length} / 5：按照记住的顺序收集。`;
    } else if (game === 'snowman') {
      board.innerHTML = `<div class="snowman" aria-label="已找到 ${s.balls} 个雪球">
        ${s.balls>=1?'<div class="snowball base"></div>':''}
        ${s.balls>=2?'<div class="snowball middle"></div>':''}
        ${s.balls>=3?'<div class="snowball head"></div><div class="snowface">••</div>':''}
        ${s.arms?'<div class="snow-arms"></div>':''}
        ${s.scarf?`<div class="scarf ${s.scarf}"></div>`:''}</div>
        <div class="snow-note">${s.balls===0?'寻找合适的雪团':`雪球 ${s.balls} / 3`}</div>
        ${s.balls<3 ? `<button class="snow-choice small" data-action="small" aria-label="选择小雪团"></button>
          <button class="snow-choice large" data-action="large" aria-label="选择大雪团"></button>
          <button class="snow-choice medium" data-action="medium" aria-label="选择中雪团"></button>` : ''}`;
      actions.innerHTML = (s.balls<3 ? '' :
        `<button data-action="red" aria-pressed="${s.scarf==='red'}">红围巾</button>
        <button data-action="blue" aria-pressed="${s.scarf==='blue'}">蓝围巾</button>
        <button data-action="arms" aria-pressed="${s.arms}" ${s.arms?'disabled':''}>添上树枝</button>`);
      message.textContent = s.balls===3 && s.scarf && s.arms ? '雪人堆好了！它会陪村庄一起度过这个冬天。' :
        s.feedback || (s.balls<3 ? '雪球要从大到小叠起来，仔细选择。' : '给雪人选一条围巾，再添上树枝。');
      document.dispatchEvent(new CustomEvent('snow-game-snowman',{detail:s.balls===3 && s.scarf && s.arms ? {scarf:s.scarf} : null}));
    } else if (game === 'lights') {
      board.classList.add('night-board');
      board.innerHTML = `<div class="game-house">${s.lit.map((lit,i) =>
        `<button class="window ${lit?'lit':''}" style="left:${4+i*19}%" data-window="${i}" aria-label="第 ${i+1} 扇窗户，${lit?'亮着':'熄灭'}" aria-pressed="${lit}"></button>`
      ).join('')}</div>`;
      message.textContent = s.lit.every(Boolean) ? `五扇窗都亮了！你用了 ${s.moves} 次点灯。` :
        `亮着 ${s.lit.filter(Boolean).length} / 5 扇窗，已点 ${s.moves} 次。每次也会影响左右相邻的窗。`;
    } else {
      board.classList.add('thaw-board');
      board.innerHTML = `<div class="patch-grid">${patchTypes.map((type,i) => {
        const revealed = s.open.includes(i) || s.found.includes(i);
        const label = revealed ? `第 ${i+1} 处：${springNames[type]}` : `拨开第 ${i+1} 处雪堆`;
        return `<button class="snow-patch ${revealed?'revealed':''}" data-patch="${i}" aria-label="${label}" ${s.found.includes(i)||s.open.includes(i)||s.open.length===2?'disabled':''}>${revealed?spring[type]:'❄'}</button>`;
      }).join('')}</div>`;
      if (s.open.length === 2) actions.innerHTML = '<button data-action="continue">盖回雪堆，继续寻找</button>';
      message.textContent = s.found.length===8 ? '四对春日礼物都找到了：小草、野花、溪水和迎春花。' :
        s.open.length===2 ? '这两处不同，记住它们的位置，再继续寻找。' :
        `已找到 ${s.found.length/2} / 4 对春日礼物。${s.open.length ? '再拨开一处试试。' : '先拨开一处雪堆。'}`;
    }
  }
  function interact(target) {
    const s = state[game];
    const restoreFocus = document.activeElement === target;
    const action = target.dataset.action;
    if (target.matches('[data-track]')) {
      if (s.steps >= 4) return;
      if (target.dataset.track === trailRoute[s.steps]) {
        s.steps++;
        s.feedback = s.steps<4 ? '脚下咯吱一响，选对了路。继续跟着路标走。' : '';
        document.dispatchEvent(new Event('snow-game-step'));
      } else s.feedback = '这条路通向树林深处，再看看村民留下的路标。';
    } else if (target.matches('[data-flake]')) {
      const index = Number(target.dataset.flake);
      if (s.caught.includes(index)) return;
      if (index === flakeOrder[s.caught.length]) {
        s.caught.push(index);
        s.feedback = '';
      } else s.feedback = '这片雪花还没轮到，再看看图鉴的顺序。';
    } else if (target.matches('[data-action]')) {
      if (game === 'snowman') {
        if (s.balls < 3) {
          if (action === ['large','medium','small'][s.balls]) {
            s.balls++;
            s.feedback = '';
          } else s.feedback = '这个雪团的大小不合适，再想想从下到上的顺序。';
        } else {
          if (action === 'red' || action === 'blue') s.scarf = action;
          if (action === 'arms') s.arms = true;
          s.feedback = '';
        }
      } else if (game === 'flakes' && action === 'clue') {
        s.showClue = !s.showClue;
        s.feedback = '';
      } else if (game === 'thaw' && action === 'continue' && s.open.length === 2) {
        s.open = [];
      } else return;
    } else if (target.matches('[data-window]')) {
      const index = Number(target.dataset.window);
      for (let i=Math.max(0,index-1);i<=Math.min(s.lit.length-1,index+1);i++) s.lit[i] = !s.lit[i];
      s.moves++;
    } else if (target.matches('[data-patch]')) {
      const index = Number(target.dataset.patch);
      if (s.found.includes(index) || s.open.includes(index) || s.open.length===2) return;
      s.open.push(index);
      if (s.open.length===2 && patchTypes[s.open[0]]===patchTypes[s.open[1]]) {
        const type = patchTypes[index];
        s.found.push(...s.open);
        s.open = [];
        document.dispatchEvent(new CustomEvent('snow-game-spring',{detail:type}));
      }
    } else return;
    render();
    if (restoreFocus) {
      const sameWindow = target.dataset.window !== undefined && board.querySelector(`[data-window="${target.dataset.window}"]`);
      const selectedAction = action && (actions.querySelector(`[data-action="${action}"]:not(:disabled)`) || board.querySelector(`[data-action="${action}"]:not(:disabled)`));
      const next = sameWindow || selectedAction || actions.querySelector('button:not(:disabled)') || board.querySelector('button:not(:disabled)');
      (next || document.getElementById('reset-game')).focus();
    }
  }
  document.getElementById('open-games').addEventListener('click', () => {
    selectGame(game);
    dialog.showModal();
  });
  document.getElementById('close-games').addEventListener('click', () => dialog.close());
  const soundButton = document.getElementById('sound');
  const gameSound = document.getElementById('game-sound');
  gameSound.addEventListener('click', () => soundButton.click());
  new MutationObserver(() => {
    gameSound.textContent = soundButton.textContent;
    gameSound.setAttribute('aria-pressed',soundButton.getAttribute('aria-pressed'));
  }).observe(soundButton,{attributes:true,childList:true,subtree:true});
  document.getElementById('reset-game').addEventListener('click', () => {
    state[game] = initialState[game]();
    render();
  });
  tabs.forEach(tab => tab.addEventListener('click', () => selectGame(tab.dataset.game)));
  board.addEventListener('click', event => interact(event.target.closest('button') || board));
  actions.addEventListener('click', event => interact(event.target.closest('button') || actions));
})();
