# AI Agent Instructions & Repository Rules 🤖

این فایل حاوی قوانین اجباری برای تمامی مدل‌ها، ربات‌ها و دستیارهای هوش مصنوعی (AI Coding Agents نظیر Google AI Studio, Gemini, Claude, Cursor, GitHub Copilot, Copilot Workspace, Roo Code, Windsurf) است که روی این مخزن کار می‌کنند.

This file defines mandatory operational directives for all AI models, coding agents, and automated development tools working on this codebase.

---

## ۱. اصل الزام به‌روزرسانی مداوم فایل README.md (اجباری / MANDATORY)

> 🔴 **دستور حیاتی برای هوش مصنوعی:**
> **هر هوش مصنوعی که هرگونه تغییر، قابلیت جدید، کامپوننت، ابزار، اندپوینت، یا بازطراحی به این پروژه اضافه می‌کند، موظف است بلافاصله پس از پیاده‌سازی کد، فایل `README.md` را بر اساس امکانات و قابلیت‌های جدید آپدیت کند.**
> - آپدیت باید در **هر دو بخش فارسی و انگلیسی** فایل `README.md` ثبت شود.
> - توضیحات ویژگی جدید باید دقیق، خوانا و با ذکر جزئیات عملکردی باشد.

> 🔴 **CRITICAL DIRECTIVE FOR ALL AI AGENTS:**
> **Any AI assistant or agent that introduces changes, new features, UI components, tools, endpoints, or architectural enhancements to this project MUST update `README.md` immediately to reflect the new functionality.**
> - Updates **MUST** be added to both the **Persian (فارسی)** and **English** sections.
> - Documentation must describe what was added, how it operates, and any user-facing benefits.

---

## ۲. اصل الزام نسخه‌بندی معنایی در هر آپدیت (Mandatory Semantic Versioning)

> 🔴 **قانون قطعی و اجباری نسخه‌بندی:**
> **هرگونه تغییر، رفع باگ، بهبود ظاهری یا قابلیت جدید در این پروژه باید همراه با ارتقای شماره نسخه بر اساس استاندارد `MAJOR.MINOR.PATCH` باشد:**
> - **PATCH (`x.y.Z + 1`)**: رفع باگ، اصلاحات کوچک UI/CSS یا متن و ترجمه.
> - **MINOR (`x.Y + 1.0`)**: افزودن قابلیت، کامپوننت، صفحه، اندپوینت یا امکان جدید (ریست `PATCH` به `0`).
> - **MAJOR (`X + 1.0.0`)**: تغییرات بنیادین یا ناسازگار با نسخه‌های قبلی (ریست `MINOR` و `PATCH` به `0`).
>
> **سه فایل الزامی که در هر آپدیت باید همگام‌سازی شوند:**
> 1. **`/package.json`**: به‌روزرسانی فیلد `"version"` (توسط `vite.config.ts` به `__APP_VERSION__` تزریق می‌شود).
> 2. **`/src/version.ts`**: به‌روزرسانی ثابت `APP_VERSION` و افزودن یک ورودی دوزبانه جدید (`title`, `title_en`, `changes`, `changes_en`, `releaseDate`, `type`) در ابتدای آرایه `RELEASE_HISTORY`.
> 3. **`/src/appVersion.ts`**: همگام‌سازی مقدار پیش‌فرض (fallback) `APP_VERSION` با نسخه جدید.

> 🔴 **CRITICAL DIRECTIVE (SEMANTIC VERSIONING):**
> Every update MUST bump the version (`MAJOR.MINOR.PATCH`) and keep `/package.json`, `/src/version.ts` (`APP_VERSION` + bilingual `RELEASE_HISTORY`), and `/src/appVersion.ts` strictly synchronized before committing.

---

## ۳. گردش کار خودکار گیت (Git Auto-Commit & Push)

- **کامیت و پوش خودکار:** پس از اتمام اعمال تغییرات درخواستی کاربر، ارتقای نسخه و به‌روزرسانی مستندات، هوش مصنوعی باید تغییرات را با یک کامیت‌مسیج توصیفی شامل شماره نسخه `(vX.Y.Z)` کامیت کرده و بلافاصله به برنچ `main` گیت‌هاب پوش کند (`git push origin main`).
- **مخزن هدف:** ریموت `origin` روی مخزن `shahbazimasoud/VideoGallery` تنظیم شده است (قوانین طراحی از `shahbazimasoud/Net-Management` اقتباس و با این پروژه همگام شده‌اند).

---

## ۴. اصول طراحی و ساختار کد (Design & Code Standards)

1. **مدال‌ها و پنجره‌های پاپ‌آپ (Modal Backdrops):**
   - تمام پنجره‌های پاپ‌آپ و مودال‌های سیستم باید دارای بک‌دراپ تار و شیشه‌ای تیره باشند (`.modal-backdrop-blur` با مشخصه `data-modal-backdrop="true"`). هیچ مودالی نباید پشت‌زمینه بدون بلور یا تک‌رنگ مات متضاد داشته باشد.
2. **کنتراست بالا و انضباط اختصاص‌پذیری CSS در تم روشن (Light Theme Contrast & CSS Architecture):**
   - تمامی دکمه‌ها و بج‌های رنگی اشباع‌شده (`-500`/`-600`/`-700`) و گرادینت‌های رنگی (`bg-gradient-to-*`) در تم روشن باید همواره متن سفید شفاف (`#FFFFFF`) داشته باشند (استفاده از `text-slate-950` یا `text-black` روی این دکمه‌ها ممنوع است).
   - سطوح و فیلترهای نیمه‌شفاف (`/5` تا `/40`) در تم روشن باید پس‌زمینه پاستلی روشن و متن تیره هم‌خانواده داشته باشند، و کلیه دکمه‌های سوییچ غیرفعال، تاگل‌های چک‌باکس و دکمه‌های پاستلی (`Card`/`Physical`, `Notes`/`Add Note`, `Data Flow`, تب‌های فیلتر و ...) در تم روشن باید همواره متن و آیکون کاملاً تیره/مشکی (`#0f172a`) بدون `style={{ color: '#ffffff' }}` یا `!text-white` داشته باشند.
   - ویجت‌های ذاتاً تیره (`.switch-faceplate-chassis`، `NetworkPortSvg`، بج‌های `TRK`/`vlan-tag`، `.port-mode-badge-trunk`/`.port-mode-badge-access`، `.cisco-terminal-header-btn`، رک‌ها و پنجره‌های ترمینال) همواره پس‌زمینه تیره و متن سفید/روشن خود را حفظ می‌کنند.
   - تمام قوانین پایه تم روشن در `src/index.css` باید با `:where()` کم‌وزن نوشته شوند تا استایل دکمه‌ها، گرادینت‌ها و بج‌ها مغلوب نشود (رجوع به قانون شماره ۲۰ در `AGENTS.md` و `GEMINI.md`).
3. **نمایش بصری پورت‌های شبکه:**
   - پورت‌های سوئیچ‌ها باید همواره از کامپوننت وکتور پورت RJ-45 (`NetworkPortSvg`) استفاده نمایند.
4. **شبیه‌سازی کامل خط فرمان سیسکو (Cisco CLI):**
   - حفظ ساختار چندمرحله‌ای (User, Privileged, Global Config, Interface Config, VLAN Config)، پشتیبانی از تاریخچه دستورات، سایدبار راهنمای دستورات و کلید مستقیم Write Memory برای پایداری در NVRAM.
5. **منوی سه‌نقطه (3-Dots Action Menu) برای اکشن‌های جداول و لیست‌ها:**
   - در هر صفحه یا ماژولی که دارای جدول یا لیستی از آیتم‌ها است و برای هر سطر تعدادی عملیات و اکشن (ویرایش، حذف، تمدید، تست، تاریخچه و غیره) وجود دارد، **به‌جای درست کردن دکمه‌های متعدد در ردیف، باید حتماً از یک دکمه منوی ۳ نقطه (`MoreVertical` از `lucide-react`) استفاده شود** که منوی دراپ‌داون اکشن‌ها را با پورتال نمایش دهد.
6. **چیدمان عمودی هدر و توضیحات بالای نوار کنترل‌ها (Header Always On Top, Controls Underneath):**
   - در تمامی صفحات، کارت‌ها و بخش‌های گزارش‌گیری، عنوان بخش (`h1`/`h2`)، بج‌های وضعیت فعال و متن توضیحی/محدوده گزارش باید **همواره به‌صورت تمام‌عرض در بالا** قرار گیرند و تمامی دکمه‌ها، سوییچ‌ها و کنترل‌های عملیاتی با یک خط جداکننده ظریف **در سطر زیر آن** چیده شوند (رجوع به قانون شماره ۲۳ در `AGENTS.md` و `GEMINI.md`). قرار دادن هدر و توضیحات در کنار نوار ابزارهای چنددکمه‌ای در یک ردیف افقی اکیداً ممنوع است.
7. **دکمه یکپارچه خروجی گزارش با منوی انتخاب فرمت (Unified Export Menu Button — Imagicle Standard):**
   - در تمامی صفحات، داشبوردها، جداول و گزارش‌هایی که قابلیت خروجی گرفتن (Export) دارند، قرار دادن دکمه‌های پراکنده و جداگانه برای هر فرمت ممنوع است؛ باید همواره از **یک دکمه واحد «خروجی / Export»** (`src/components/common/ReportExportMenuButton.tsx` به سبک صفحه VOIP Imagicle) استفاده شود که با کلیک روی آن منوی انتخاب محدوده (فیلترشده/کامل) و فرمت خروجی (HTML، CSV/اکسل، چاپ/PDF با فریم مخفی، JSON و ...) باز می‌شود (رجوع به قانون شماره ۲۴ در `AGENTS.md` و `GEMINI.md`).
8. **اعلان‌های شناور پورتال و ممنوعیت کامل `alert()` / `confirm()` (Floating Portal Toast & `DeleteConfirmModal`):**
   - استفاده از دیالوگ‌های بومی مرورگر (`window.alert`, `window.confirm`, `alert`, `confirm`) در سراسر پنل ممنوع است.
   - برای بازخورد عملیات (موفقیت، خطا، اطلاع‌رسانی) باید از کامپوننت شناور مبتنی بر پورتال `src/components/common/AppToast.tsx` در موقعیت `bottom-11` (بالای فوتر `h-8`) با `z-[1000010]` استفاده شود تا با اسکرول صفحه از دید خارج نشود.
   - برای تایید هرگونه حذف (ویدیو، دسته‌بندی، حذف دسته‌جمعی و سایر رکوردها) باید از `src/components/common/DeleteConfirmModal.tsx` استفاده شود و برای منوی عملیات سطرهای جدول از `src/components/common/ActionMenuPortal.tsx` بهره گرفته شود.

---

*این فایل توسط همه ابزارهای هوش مصنوعی معتبر به عنوان راهنمای سیستمی (System Prompt / Instructions) شناسایی می‌شود.*

