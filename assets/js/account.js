(()=>{"use strict";
const $=id=>document.getElementById(id);
const arena=document.querySelector("main.arena");
if(!arena)return;
const screen=document.createElement("main");screen.id="aj-auth-screen";screen.className="aj-auth-screen";
screen.innerHTML=`<section class="aj-auth-card"><div class="aj-auth-brand">AJ<span>79</span> <small>DOZ ARENA</small></div>
<h1 id="aj-auth-title">به میدان رقابت خوش آمدی</h1><p class="aj-auth-sub">برای ورود به دنیای AJ79 ابتدا وارد حساب شو یا حساب جدید بساز.</p>
<div class="aj-auth-tabs"><button type="button" class="active" data-auth-tab="login">ورود</button><button type="button" data-auth-tab="register">ساخت حساب</button></div>
<form id="aj-login-form" class="aj-auth-form">
<label>نام کاربری (ID)<input name="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9]+" autocomplete="username"></label>
<label>رمز عبور<input name="password" type="password" required autocomplete="current-password"></label><button class="aj-auth-submit" type="submit">ورود به بازی</button></form>
<form id="aj-register-form" class="aj-auth-form" hidden>
<label>اسم<input name="name" required minlength="2" maxlength="40"></label>
<label>نام کاربری (ID)<input name="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9]+" autocomplete="username"></label>
<label>ایمیل<input name="email" type="email" required maxlength="254"></label>
<label>شماره همراه<input name="phone" type="tel" required maxlength="20" placeholder="+98912..."></label>
<label>آواتار آماده<select name="avatar"><option value="avatar-1">آواتار ۱</option><option value="avatar-2">آواتار ۲</option><option value="avatar-3">آواتار ۳</option><option value="avatar-4">آواتار ۴</option><option value="avatar-5">آواتار ۵</option><option value="avatar-6">آواتار ۶</option></select></label>
<label>تصویر شخصی<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label>
<label>بیوگرافی<textarea name="bio" maxlength="240" rows="3"></textarea></label>
<label>رمز عبور<input name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
<label>تکرار رمز عبور<input name="confirmPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password"></label>
<button class="aj-auth-submit" type="submit">ساخت حساب و ورود</button></form><p id="aj-auth-status" role="status" aria-live="polite"></p></section>`;
document.body.insertBefore(screen,arena);
const status=$("aj-auth-status"),login=$("aj-login-form"),register=$("aj-register-form");let selectedPhoto="";
const say=t=>status.textContent=t;
const api=async(path,body,token,method="POST")=>{const r=await fetch(path,{method,headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},...(body?{body:JSON.stringify(body)}:{})});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"ارتباط با سرور برقرار نشد.");return d};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function renderProfile(a){
const panel=$("#profile");if(!panel)return;
panel.innerHTML=`<h1>پروفایل بازیکن</h1><div class="aj-profile-head"><div class="aj-avatar">${a.avatar?.startsWith("data:image/")?`<img src="${a.avatar}" alt="تصویر پروفایل">`:"<span>♟</span>"}</div><div><h2>${esc(a.name)}</h2><p>@${esc(a.username)}</p><small>شناسه کاربری دائمی و غیرقابل‌تغییر</small></div></div>
<form id="aj-profile-form" class="aj-auth-form aj-profile-form"><label>اسم نمایشی<input name="name" required minlength="2" maxlength="40" value="${esc(a.name)}"></label><label>نام کاربری (غیرقابل‌تغییر)<input value="${esc(a.username)}" disabled></label><label>ایمیل<input value="${esc(a.email)}" disabled></label><label>شماره همراه<input value="${esc(a.phone)}" disabled></label><label>آواتار آماده<select name="avatar"><option value="avatar-1">آواتار ۱</option><option value="avatar-2">آواتار ۲</option><option value="avatar-3">آواتار ۳</option><option value="avatar-4">آواتار ۴</option><option value="avatar-5">آواتار ۵</option><option value="avatar-6">آواتار ۶</option></select></label><label>تغییر تصویر<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label><label>بیوگرافی<textarea name="bio" maxlength="240" rows="3">${esc(a.bio)}</textarea></label><button class="aj-auth-submit" type="submit">ذخیره تغییرات</button></form><button type="button" class="aj-logout" id="aj-logout">خروج از حساب</button><p id="aj-profile-status" role="status"></p>`;
const form=$("#aj-profile-form");form.elements.avatar.value=/^avatar-[1-6]$/.test(a.avatar)?a.avatar:"avatar-1";let photo="";
form.elements.photo.addEventListener("change",e=>{const f=e.target.files?.[0];photo="";if(!f)return;if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size>200*1024){e.target.value="";$("#aj-profile-status").textContent="تصویر باید PNG، JPG یا WebP و حداکثر ۲۰۰ کیلوبایت باشد.";return;}const reader=new FileReader();reader.onload=()=>photo=String(reader.result);reader.readAsDataURL(f)});
form.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(form),s=$("#aj-profile-status");try{s.textContent="در حال ذخیره...";const d=await api("/api/auth/profile",{name:f.get("name"),bio:f.get("bio"),avatar:photo||f.get("avatar")},window.__ajToken);renderProfile(d.account);$("#aj-profile-status").textContent="پروفایل با موفقیت ذخیره شد."}catch(err){s.textContent=err.message}});
$("#aj-logout").addEventListener("click",async()=>{try{await api("/api/auth/logout",{},window.__ajToken)}catch{}sessionStorage.removeItem("aj79_doz_token");window.__ajToken=null;location.reload()});
}
function enter(account){screen.hidden=true;arena.style.display="";document.body.classList.add("account-ready");const foot=document.querySelector(".nav-foot");if(foot)foot.textContent=account.name+" · @"+account.username;renderProfile(account);}
function showTab(isReg){login.hidden=isReg;register.hidden=!isReg;document.querySelectorAll("[data-auth-tab]").forEach(x=>x.classList.toggle("active",x.dataset.authTab===(isReg?"register":"login")));$("aj-auth-title").textContent=isReg?"ساخت حساب AJ79":"به میدان رقابت خوش آمدی";say("")}
document.querySelectorAll("[data-auth-tab]").forEach(b=>b.addEventListener("click",()=>showTab(b.dataset.authTab==="register")));
const readPhoto=(input,callback)=>{const f=input.files?.[0];if(!f){callback("");return}if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size>200*1024){input.value="";say("تصویر باید PNG، JPG یا WebP و حداکثر ۲۰۰ کیلوبایت باشد.");return}const reader=new FileReader();reader.onload=()=>callback(String(reader.result));reader.readAsDataURL(f)};
register.elements.photo.addEventListener("change",e=>readPhoto(e.target,v=>selectedPhoto=v));
login.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(login);try{say("در حال ورود...");const d=await api("/api/auth/login",{username:f.get("username"),password:f.get("password")});window.__ajToken=d.token;sessionStorage.setItem("aj79_doz_token",d.token);enter(d.account)}catch(err){say(err.message)}});
register.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(register);if(f.get("password")!==f.get("confirmPassword"))return say("رمز عبور و تکرار آن یکسان نیستند.");if(!/^[A-Za-z0-9]{3,20}$/.test(f.get("username")))return say("نام کاربری فقط باید شامل ۳ تا ۲۰ حرف انگلیسی و عدد باشد.");try{say("در حال ساخت حساب...");const d=await api("/api/auth/register",{name:f.get("name"),username:f.get("username"),email:f.get("email"),phone:f.get("phone"),bio:f.get("bio"),avatar:selectedPhoto||f.get("avatar"),password:f.get("password")});window.__ajToken=d.token;sessionStorage.setItem("aj79_doz_token",d.token);enter(d.account)}catch(err){say(err.message)}});
const token=sessionStorage.getItem("aj79_doz_token");arena.style.display="none";if(token){window.__ajToken=token;fetch("/api/auth/me",{headers:{authorization:"Bearer "+token}}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();enter(d.account)}).catch(()=>{sessionStorage.removeItem("aj79_doz_token");screen.hidden=false})}
})();