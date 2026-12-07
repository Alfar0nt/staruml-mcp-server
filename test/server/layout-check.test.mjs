import assert from "node:assert/strict";
import { test } from "node:test";
import { checkLayout } from "../../extension/lib/layout-check.js";

// fake type constructors
class FakeNodeView {}
class FakeFrameView {}
class FakeModel { constructor(name) { this.name = name; this._id = "m" + Math.random().toString(36).slice(2); } }

class FakeView extends FakeNodeView {
  constructor(model, box) {
    super();
    this.model = model;
    this._id = "v" + Math.random().toString(36).slice(2);
    this._box = box;
  }
  getBoundingBox() {
    if (!this._box) return null;
    return this._box;
  }
}

class FakeDiagram {
  constructor(ownedViews) {
    this.ownedViews = ownedViews;
    this._id = "d" + Math.random().toString(36).slice(2);
    this.name = "TestDiagram";
    this.constructor = { name: "UMLClassDiagram" };
  }
}

const fakeApp = {
  repository: {
    get: (id) => fakeApp._diagram
  },
  _diagram: null
};

const fakeType = {
  NodeView: FakeNodeView,
  UMLFrameView: FakeFrameView
};

test("checkLayout returns 404 for unknown diagram", () => {
  const app = { repository: { get: () => null } };
  try {
    checkLayout(app, fakeType, "nonexistent");
    assert.fail("should throw");
  } catch (e) {
    assert.equal(e.statusCode, 404);
    assert.equal(e.message, "Diagram not found");
  }
});

test("checkLayout ignores FrameView", () => {
  const modelA = new FakeModel("A");
  const modelB = new FakeModel("B");
  const viewA = new FakeView(modelA, { x1: 0, y1: 0, x2: 100, y2: 100 });
  const viewB = new FakeView(modelB, { x1: 50, y1: 50, x2: 150, y2: 150 });
  const frameView = Object.create(FakeFrameView.prototype);
  frameView._id = "frame1";
  const diagram = new FakeDiagram([viewA, viewB, frameView]);
  fakeApp._diagram = diagram;
  const result = checkLayout(fakeApp, fakeType, diagram._id);
  assert.equal(result.nodes, 2);
  assert.equal(result.overlaps.length, 1);
  assert.equal(result.ok, false);
});

test("checkLayout ignores views with null box", () => {
  const model = new FakeModel("NoBox");
  const view = new FakeView(model, null);
  const diagram = new FakeDiagram([view]);
  fakeApp._diagram = diagram;
  const result = checkLayout(fakeApp, fakeType, diagram._id);
  assert.equal(result.nodes, 0);
  assert.ok(result.ok);
});

test("checkLayout counts total overlaps and caps reported to 100", () => {
  const views = [];
  for (let i = 0; i < 20; i++) {
    const m = new FakeModel("N" + i);
    const v = new FakeView(m, { x1: i * 5, y1: i * 5, x2: i * 5 + 100, y2: i * 5 + 100 });
    views.push(v);
  }
  const diagram = new FakeDiagram(views);
  fakeApp._diagram = diagram;
  const result = checkLayout(fakeApp, fakeType, diagram._id);
  const expected = 20 * 19 / 2;
  assert.equal(result.overlapCount, expected);
  assert.equal(result.overlaps.length, 100);
  assert.ok(result.ok === false);
});
