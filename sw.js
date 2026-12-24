// 인터넷이 끊겨도 앱이 다시 열리게 함. 연결돼 있으면 늘 새 파일을 쓰고, 끊겼거나 3초 넘게 답이 없으면 보관해 둔 파일로 엶
// 구글 시트로 오가는 요청은 건드리지 않음. 기존 앱의 보관함(vertical-badminton-v1)도 건드리지 않음
const CACHE = 'vertical-badminton-new-v1';
const mine = url => [location.host, 'unpkg.com', 'cdn.jsdelivr.net'].includes(new URL(url).host);

addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));

// 화면이 다 뜬 뒤 index.html이 쓴 파일 목록을 보내 옴. 하나라도 못 받으면 예전 보관본을 그대로 둠
addEventListener('message', e => e.waitUntil((async () => {
    const cache = await caches.open(CACHE), urls = [...new Set(e.data.filter(mine))];
    await cache.addAll(urls);
    for (const old of await cache.keys()) if (!urls.includes(old.url)) await cache.delete(old);
})()));

addEventListener('fetch', e => {
    if (e.request.method !== 'GET' || !mine(e.request.url)) return;
    e.respondWith((async () => {
        const saved = await (await caches.open(CACHE)).match(e.request), fresh = fetch(e.request);
        return saved ? Promise.race([fresh, new Promise(r => setTimeout(r, 3000, saved))]).catch(() => saved) : fresh;
    })());
});
