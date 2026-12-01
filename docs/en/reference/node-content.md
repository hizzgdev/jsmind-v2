# Node content

Every `JmNode` must carry a `content: JmNodeContent`. The only type currently published is `text`.

See also the [Nodes](/en/reference/api/node) API reference.

## 1. Types

```ts
const JmNodeContentType = { Text: 'text' } as const;
```

`type` is `'text'`, and `value` is a `string`. In the type declaration, `value` is `unknown`, leaving room for later extensions (images, rich text, and so on). If an unrecognized `type` is encountered, deserialization **throws**; it does not silently fall back.

## 2. Creation

```ts
// Recommended
const content = JmNodeContent.createText('node text');

// Equivalent, but more verbose
const content = new JmNodeContent(JmNodeContentType.Text, 'node text');
```

The constructor validates `type`: if it is not one of the `JmNodeContentType` values, it throws `Error`.

## 3. Type checks

```ts
content.isText()                         // → true
content.hasType(JmNodeContentType.Text)  // → true, equivalent
content.getText()                        // → 'node text'; throws Error if it is not text
```

## 4. Use on a node

```ts
const mind = new JmMind({ name: 'My map' });
mind.root.content = JmNodeContent.createText('Root');

mind.addNode(
    JmNodeContent.createText('Child'),
    { parentId: mind.root.id }
);
```

`addChildNode` also accepts a string or a `JmNodeContent` and is a shorter way to add a child under a given parent.

## 5. Updating

`JmNodeContent` is an immutable value object. Do not change `type` or `value` on an object that already exists. To change the text or type on a node, assign a new content object:

```ts
node.content = jsMind.NodeContent.createText('new text');
```

Replacing the whole object goes through the node's `content` setter, which emits `NodeUpdated` so an already-open view can follow, without auto-recentering the viewport. `node.content.value = 'new text'` only mutates the object in place: it does not emit that event, and the view does not update.

This is different from `node.style`. A style is a set of optional overrides you can patch field by field; content is one complete type-and-value and is only replaced as a whole.

## 6. Serialization

```json
{
  "id": "jm-a1",
  "content": { "type": "text", "value": "node text" }
}
```

`type` and `value` are written into JSON as-is, and read back as-is during deserialization.
