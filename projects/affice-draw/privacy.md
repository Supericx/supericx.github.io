---
layout: project-page
title: Affice Draw Privacy Policy
description: How Affice Draw handles local notes, optional iCloud sync, GitHub publishing, and support requests.
permalink: /projects/affice-draw/privacy/
---

[简体中文](#zh) · Effective November 30, 2026
{: .page-meta}

Lei Zhang develops Affice Draw. You can write and draw without an Affice Draw account. The app has no advertising, analytics SDKs, or developer-operated server for your notes. The developer does not sell your data or use it to track you across apps or websites.

### Notes on your device

The app saves handwriting, Markdown text, titles, folders, note links, and imported content in your local library. A supported Notability import can include a copy of the original file. The app keeps recovery copies to help restore an interrupted save. If you export a note, you choose where the exported copy goes.

### iCloud sync

In versions with iCloud support, sync is initially on and can be switched off in **Settings → iCloud**. When sync is active and you are signed in to iCloud, the app sends note snapshots and their metadata, including imported originals and trash status, to your private Apple CloudKit database. The app uses an account-specific identifier to avoid mixing libraries across Apple Accounts. A connected blog’s repository name and branch also sync through iCloud. The developer cannot browse your private note library. [Apple Privacy Policy](https://www.apple.com/legal/privacy/)

### GitHub publishing

If you connect a GitHub blog, the app contacts GitHub to read the repository and download posts. When you confirm publication, it sends the selected post’s title, text, file path, and metadata, including a note identifier, to that repository. Content sent to a public repository may be read by anyone. A repository token, if supplied, is sent to GitHub to authorize requests. It is stored in the device’s Keychain or, on Mac builds without Keychain support, in memory until you quit. The token is excluded from iCloud sync. [GitHub Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)

### Retention and deletion

- Notes moved to **Trash** remain recoverable. To clear the entire local library, export anything you want to keep, turn off sync, and remove the app and its data from the device. Exported files and system backups are separate copies.
- Turning off sync stops future transfers on that device. To remove existing cloud data, turn off sync on your other devices and use your Apple Account’s iCloud storage controls for Affice Draw, where available.
- **Settings → GitHub Blog → Disconnect blog** removes the connection and its saved token on that device. You can also revoke the token on GitHub. Downloaded posts stay in your library. To take down a published post, remove it from the repository and its published site. Earlier commits may still contain it.

### Support and this website

If you email support, Lei Zhang receives your email address, message, and any attachments through Gmail. These are used to answer and follow up on your request and kept as long as needed for that purpose. To ask a privacy question or request deletion of support correspondence, email [supericzl@gmail.com](mailto:supericzl@gmail.com?subject=Affice%20Draw%20Privacy).

These web pages use GitHub Pages for hosting and Google Fonts for typography. Opening a page sends ordinary web requests, including your IP address, to those providers. GitHub logs visitor IP addresses for security. [GitHub Pages data collection](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) · [Google Fonts privacy](https://developers.google.com/fonts/faq/privacy)

<section id="zh" lang="zh-Hans" markdown="1">

### Affice Draw 隐私政策

生效日期为 2026 年 11 月 30 日。Affice Draw 由 Lei Zhang 开发。你可以直接手写或打字，无需注册 App 账户。App 没有广告、第三方行为分析 SDK 或开发者运营的笔记服务器。开发者不会出售你的数据，也不会用它跨 App 或网站追踪你。

**设备上的笔记。** 手写内容、Markdown 文本、标题、文件夹、笔记链接和导入内容保存在本地资料库。导入受支持的 Notability 文件时，笔记中可能保留原文件。App 会保留恢复副本，以便在保存中断时恢复数据。导出文件的去向由你选择。

**iCloud 同步。** 支持 iCloud 的版本初始开启同步，可在 **Settings → iCloud** 关闭。开启同步并登录 iCloud 时，笔记快照和元数据（包括导入的原文件和废纸篓状态）会传到你的 Apple 私有 CloudKit 数据库。App 使用账户专属标识来区分不同 Apple 账户的资料库。已连接博客的仓库名称和分支也会通过 iCloud 同步。开发者无法浏览你的私有笔记库。[Apple 隐私政策](https://www.apple.com/legal/privacy/)

**GitHub 发布。** 连接博客后，App 会向 GitHub 请求仓库信息并下载文章。确认发布时，App 会将所选文章的标题、正文、文件路径和包括笔记标识在内的元数据提交到目标仓库。任何人都可能读到公开仓库中的内容。你提供的令牌用于向 GitHub 验证请求，保存在本机钥匙串中；无法使用钥匙串的 Mac 版本仅在运行期间将令牌存于内存。令牌不参与 iCloud 同步。[GitHub 隐私声明](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement)

**保留与删除。** 移入 **Trash** 的笔记仍可恢复。若要清空整台设备的本地资料库，请先导出要保留的笔记，再关闭同步并删除 App 及其数据。导出文件和系统备份需另行管理。关闭同步会停止这台设备后续的传输。要清理已有的云端数据，请也在其他设备上关闭同步，并在 Apple 账户的 iCloud 储存空间设置中管理 Affice Draw 数据（如有此选项）。

在 **Settings → GitHub Blog → Disconnect blog** 中断开连接会移除本机保存的连接和令牌，已下载的文章仍在本地。你也可以在 GitHub 撤销令牌。如需撤下已发布文章，请从仓库及发布的网站中移除；较早的 Git 提交仍可能保留副本。

**技术支持与本网站。** 如果你发邮件联系支持，Lei Zhang 会通过 Gmail 收到你的邮箱地址、正文和附件，用于回复和跟进，并在处理请求所需的期间保留。隐私问题或删除支持邮件的请求，请发至 [supericzl@gmail.com](mailto:supericzl@gmail.com?subject=Affice%20Draw%20Privacy)。本网站使用 GitHub Pages 托管，并从 Google Fonts 加载字体。访问网页时，这些服务会收到包含 IP 地址的常规网络请求。GitHub 会出于安全目的记录访客 IP 地址。

</section>
