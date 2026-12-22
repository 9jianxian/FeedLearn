# FeedLearn 排版示例

## 行内样式

按 <kbd>Ctrl</kbd> + <kbd>S</kbd> 保存。用 <u>下划线</u> 标注术语，用 <mark>高亮</mark> 标出结论。

<p align="center"><strong>居中标题</strong><br>第二行文字</p>

<span style="color:#378b79">绿色文字</span>、<del>已删内容</del> 与 HTML 实体 A &amp; B。

水的化学式是 H<sub>2</sub>O，正方形面积为 x<sup>2</sup>。也可写成 H~2~O 和 x^2^。

## 表格与公式

<table>
<tr><th>图形</th><th>面积</th></tr>
<tr><td>正方形</td><td>a<sup>2</sup></td></tr>
<tr><td>圆</td><td>πr<sup>2</sup></td></tr>
</table>

> [!TIP]
> ==先试着计算==，再展开下方的答案。

半径为 $r$ 的圆，面积是多少？

<details>
<summary>查看答案</summary>

$$
A = \pi r^2
$$

</details>

## 带链接的图片

这张图来自同目录下的 images 文件夹。单独导入本文件时，图片目录请选择 docs。点图片可放大，在全文中点「打开图片链接」可以访问项目主页。

<a href="https://github.com/9jianxian/FeedLearn"><img src="images/reader.png" alt="FeedLearn 阅读界面" width="440"></a>

下面的 HTML 示例只显示源码。

~~~html
<img src="images/reader.png" style="zoom:50%" alt="阅读界面">
~~~
