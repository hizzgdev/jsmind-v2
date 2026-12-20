---
title: 教程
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
  const name = pickThumbnail(assetNames, post.id, 'zh');
  return name === null ? null : assetUrls.get(name);
}

const caseCount = posts.filter((post) => post.tags.some((tag) => tagTone(tag) === 'is-case')).length;
</script>

<div class="tm-page">
  <header class="tm-cover">
    <p class="tm-kicker">jsMind 2.x</p>
    <h1 class="tm-title">jsMind V2 <span class="tm-hl">教程</span></h1>
    <p class="tm-lede">每篇教程带你把一件事做成：一个具体技巧，或者一个带示例文件的完整场景。jsMind 2.x 目前是 preview，内容可能随版本变化。</p>
    <dl class="tm-facts">
      <div><dt>已发布</dt><dd>{{ posts.length }}</dd></div>
      <div><dt>技巧</dt><dd>{{ posts.length - caseCount }}</dd></div>
      <div><dt>案例</dt><dd>{{ caseCount }}</dd></div>
    </dl>
    <nav class="tm-links">
      <a href="../../docs/zh/">文档</a>
      <a href="../../playground.html">Playground</a>
    </nav>
  </header>
  <section>
    <p class="tm-index-head">目录 · 最新在前</p>
    <!--
      刻意不编号：列表是最新在前，按位置编号的话每发一篇新教程，
      已有每一行的号都会整体后移；而帖子自己的 `id` 是作者侧的坐标，
      不该出现在读者眼前。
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
    <p v-else class="tm-empty">新教程发布后会列在这里。在此之前，安装、API 和 CLI 的说明都在产品文档里。</p>
  </section>
</div>
