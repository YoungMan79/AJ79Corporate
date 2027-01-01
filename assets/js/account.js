(()=>{"use strict";
const $=id=>document.getElementById(id);
const arena=document.querySelector("main.arena");
if(!arena)return;
const screen=document.createElement("main");
screen.id="aj-auth-screen";screen.className="aj-auth-screen";
screen.innerHTML=`
<section class="aj-auth-card">
 <div class="aj-auth-brand">AJ<span>79</span> <small>DOZ ARENA</small></div>
 <h1 id="aj-auth-title">به میدان رقابت خوش آمدی</h1>
 <p class="aj-auth-sub">برای ورود به دنیای AJ79 ابتدا وارد حساب شو یا حساب جدید بساز.</p>
 <div class="aj-auth-tabs"><button type="button" class="active" data-auth-tab="login">ورود</button><button type="button" data-auth-tab="register">ساخت حساب</button></div>
 <form id="aj-login-form" class="aj-auth-form">
  <label>نام کاربری (ID)<input name="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9]+" autocomplete="username" placeholder="فقط حروف و اعداد انگلیسی"></label>
  <label>رمز عبور<input name="password" type="password" required autocomplete="current-password" placeholder="رمز عبور"></label>
  <button class="aj-auth-submit" type="submit">ورود به بازی</button>
 </form>
 <form id="aj-register-form" class="aj-auth-form" hidden>
  <label>اسم<input name="name" required minlength="2" maxlength="40" autocomplete="name" placeholder="نام نمایشی"></label>
  <label>نام کاربری (ID)<input name="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9]+" autocomplete="username" placeholder="۳ تا ۲۰ حرف یا عدد انگلیسی"></label>
  <label>ایمیل<input name="email" type="email" required maxlength="254" autocomplete="email" placeholder="name@example.com"></label>
  <label>شماره همراه<input name="phone" type="tel" required maxlength="20" autocomplete="tel" placeholder="+98912..."></label>
  <label>تصویر پروفایل
   <select name="avatar"><option value="avatar-1">آواتار ۱</option><option value="avatar-2">آواتار ۲</option><option value="avatar-3">آواتار ۳</option><option value="avatar-4">آواتار ۴</option><option value="avatar-5">آواتار ۵</option><option value="avatar-6">آواتار ۶</option></select>
  </label>
  <label>یا بارگذاری تصویر شخصی<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label>
  <label>بیوگرافی<textarea name="bio" maxlength="240" rows="3" placeholder="کمی درباره خودت بنویس (اختیاری)"></textarea></label>
  <label>رمز عبور<input name="password" type="password" required minlength="10" maxlength="128" autocomplete="new-password" placeholder="حداقل ۱۰ نویسه"></label>
  <label>تکرار رمز عبور<input name="confirmPassword" type="password" required minlength="10" maxlength="128" autocomplete="new-password" placeholder="رمز عبور را دوباره وارد کن"></label>
  <button class="aj-auth-submit" type="submit">ساخت حساب و ورود</button>
 </form>
 <p id="aj-auth-status" role="status" aria-live="polite"></p>
 <div id="aj-account-summary" hidden></div>
</section>`;
document.body.insertBefore(screen,arena);
const status=$("aj-auth-status"),login=$("aj-login-form"),register=$("aj-register-form");
let selectedPhoto="";
const say=t=>status.textContent=t;
const api=async(path,body,token)=>{const r=await fetch(path,{method:"POST",headers:{"content-type":"application/json",...(token?{authorization:"Bearer "+token}:{})},body:JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||"ارتباط با سرور برقرار نشد.");return d};
function enter(account){sessionStorage.setItem("aj79_doz_token",window.__ajToken);screen.hidden=true;arena.style.display="";document.body.classList.add("account-ready");const foot=document.querySelector(".nav-foot");if(foot)foot.textContent=account.name+" · @"+account.username;const profile=document.querySelector("#profile .empty");if(profile)profile.innerHTML="<b>"+escapeHtml(account.name)+"</b><p>@"+escapeHtml(account.username)+"</p><p>"+escapeHtml(account.bio||"هنوز بیوگرافی ثبت نشده است.")+"</p>";}
function escapeHtml(v){return String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
document.querySelectorAll("[data-auth-tab]").forEach(b=>b.addEventListener("click",()=>{const isReg=b.dataset.authTab==="register";login.hidden=isReg;register.hidden=!isReg;document.querySelectorAll("[data-auth-tab]").forEach(x=>x.classList.toggle("active",x===b));$("aj-auth-title").textContent=isReg?"ساخت حساب AJ79":"به میدان رقابت خوش آمدی";say("");}));
$("aj-register-form").elements.photo.addEventListener("change",e=>{const f=e.target.files?.[0];selectedPhoto="";if(!f)return;if(!["image/png","image/jpeg","image/webp"].includes(f.type)||f.size>200*1024){e.target.value="";say("تصویر باید PNG، JPG یا WebP و حداکثر ۲۰۰ کیلوبایت باشد.");return;}const reader=new FileReader();reader.onload=()=>selectedPhoto=String(reader.result);reader.readAsDataURL(f)});
login.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(login);try{say("در حال ورود...");const d=await api("/api/auth/login",{username:f.get("username"),password:f.get("password")});window.__ajToken=d.token;enter(d.account)}catch(err){say(err.message)}});
register.addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(register);if(f.get("password")!==f.get("confirmPassword"))return say("رمز عبور و تکرار آن یکسان نیستند.");const id=f.get("username");if(!/^[A-Za-z0-9]{3,20}$/.test(id))return say("نام کاربری فقط باید شامل ۳ تا ۲۰ حرف انگلیسی و عدد باشد.");try{say("در حال ساخت حساب...");const d=await api("/api/auth/register",{name:f.get("name"),username:id,email:f.get("email"),phone:f.get("phone"),bio:f.get("bio"),avatar:selectedPhoto||f.get("avatar"),password:f.get("password")});window.__ajToken=d.token;enter(d.account)}catch(err){say(err.message)}});
const token=sessionStorage.getItem("aj79_doz_token");arena.style.display="none";if(token){fetch("/api/auth/me",{headers:{authorization:"Bearer "+token}}).then(async r=>{if(!r.ok)throw Error();const d=await r.json();window.__ajToken=token;enter(d.account)}).catch(()=>{sessionStorage.removeItem("aj79_doz_token");screen.hidden=false;arena.style.display="none"})}else arena.style.display="none";
})();