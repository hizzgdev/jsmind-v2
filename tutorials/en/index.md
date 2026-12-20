---
title: Tutorials
layout: home
markdownStyles: false
---

<script setup>
import { withBase } from 'vitepress';
import { data as posts } from './posts.data.ts';
import { pickThumbnail, tagTone } from '../.vitepress/tutorial-entry';

const assetUrls = new Map(
  Object.entries(import.meta.glob('../assets/*.png', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1), url])
);
const assetNames = [...assetUrls.keys()];

function thumbnailOf(post) {
  const name = pickThumbnail(assetNames, post.id, 'en');
  return name === null ? null : assetUrls.get(name);
}

const caseCount = posts.filter((post) => post.tags.some((tag) => tagTone(tag) === 'is-case')).length;
</script>

<div class="tm-page">
  <header class="tm-cover">
    <p class="tm-kicker">jsMind 2.x</p>
    <h1 class="tm-title">jsMind V2 <span class="tm-hl">tutorials</span></h1>
    <p class="tm-lede">Each tutorial walks through one thing you can do with jsMind 2.x — a single technique, or a complete scenario with example files. jsMind 2.x is currently a preview, so details may change between releases.</p>
    <dl class="tm-facts">
      <div><dt>Published</dt><dd>{{ posts.length }}</dd></div>
      <div><dt>How-to</dt><dd>{{ posts.length - caseCount }}</dd></div>
      <div><dt>Case</dt><dd>{{ caseCount }}</dd></div>
    </dl>
    <nav class="tm-links">
      <a href="../../docs/en/">Documentation</a>
      <a href="../../playground.html">Playground</a>
    </nav>
  </header>
  <section>
    <p class="tm-index-head">Contents · newest first</p>
    <!--
      No row number on purpose. The list is newest first, so a position would
      renumber every row each time a tutorial is published, and a post's own
      `id` is an author-side coordinate readers are not meant to see.
    -->
    <ol v-if="posts.length" class="tm-rows">
      <li v-for="post in posts" :key="post.url" class="tm-row">
        <a class="tm-row-link" :href="withBase(post.url)">
          <span class="tm-text">
            <span class="tm-row-title">{{ post.title }}</span>
            <span class="tm-meta">
              <span v-for="tag in post.tags" :key="tag" class="tutorial-tag" :class="tagTone(tag)">{{ tag }}</span>
              <time :datetime="post.updated">{{ post.updated }}</time>
            </span>
          </span>
          <img v-if="thumbnailOf(post)" class="tm-thumb" :src="thumbnailOf(post)" alt="" loading="lazy">
        </a>
      </li>
    </ol>
    <p v-else class="tm-empty">New tutorials will be listed here as they are published. Until then, installation, the API and the CLI are covered by the product documentation.</p>
  </section>
</div>
