import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
const flow = source.slice(source.indexOf('async function refreshCardOrder'), source.indexOf("form.addEventListener('submit'", source.indexOf('async function finishOrder')));
function simulate(result) {
  const button = () => ({ addEventListener(_, fn) { this.click = fn; } });
  const ctx = {
    indicate() {ctx.busy = true;}, endProgress() {ctx.busy = false;}, cardStorageKey: 'pending', payCard: button(), verifyCard: button(), cardStatus: {}, pending: { paymentMethod: 'card' },
    document: { querySelector: () => ({}) }, won: String, sessionStorage: {setItem() {}},
    URL, location: { origin: 'https://example.com' }, show() {}, checkout: null,
    calls: 0, lookups: 0,
    cardSdk: { requestPayment: async () => { ctx.atOpen = ctx.busy; ctx.calls++; return result(); } },
    completeOrder: async () => ++ctx.lookups > 1 && ctx.paid ? {paid:true} : {checkout:{ totalAmount:4000 }},
    finishReceipt() {ctx.done = true;}
  };
  vm.runInNewContext(flow, ctx);
  return ctx;
}

test('최초 업로드 후 한 번만 자동 호출하고 승인 확인 후 종료', async () => {
  const ctx = simulate(() => ({}));
  ctx.paid = true;
  await ctx.finishOrder({});
  assert.equal(ctx.calls, 1);
  assert.equal(ctx.done, true);
  assert.equal(ctx.atOpen,false);
  assert.equal(ctx.busy,false);
  assert.equal(ctx.payCard.hidden, true);
});

test('차단 또는 취소 후 수동 재시도만 허용하고 복귀 및 재조회 시 자동 호출하지 않음', async () => {
  for (const result of [() => { throw Error('blocked'); }, () => ({code:'cancel'})]) {
    const ctx = simulate(result);
    await ctx.finishOrder({});
    assert.equal(ctx.payCard.hidden, false);
    assert.equal(ctx.payCard.disabled, false);
    await ctx.verifyCard.click({});
    await ctx.refreshCardOrder();
    assert.equal(ctx.calls, 1);
    await ctx.payCard.click();
    assert.equal(ctx.calls, 2);
  }
});

test('진행창은 단계에 따라 퍼센트를 표시하고 결제창 전에 닫힌다', () => {
  const parts = {h2:{}, p:{}, '.busy-meter':{}, progress:{}, b:{}};
  const busy = {
    querySelector: key => parts[key], addEventListener() {},
    showModal() { assert.ok(!this.open); this.open = true; },
    close() { this.open = false; }
  };
  const ctx = {document:{querySelector: () => busy}};
  vm.runInNewContext(source.slice(source.indexOf('const busy ='), source.indexOf('function won(')),ctx);
  ctx.indicate('음원 업로드 중','전송',36.2);
  assert.equal(busy.open,true);
  assert.equal(parts.b.textContent,'36%');
  ctx.indicate('카드 결제 준비 중','준비');
  assert.equal(parts['.busy-meter'].hidden,true);
  ctx.endProgress();
  assert.equal(busy.open,false);
});
