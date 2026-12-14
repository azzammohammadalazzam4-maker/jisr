import type { PageId } from "../App";
import type { Health, Stats } from "../lib/types";

type Props = {
  health: Health | null;
  stats: Stats | null;
  onNavigate: (page: PageId) => void;
  onRefresh: () => void;
};

export function Home({ health, stats, onNavigate, onRefresh }: Props) {
  const hasMotion = (stats?.templates ?? 0) > 0;

  return (
    <div className="page home">
      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">منصة تواصل ثنائية الاتجاه · معالجة محلية</p>
          <h1>
            أن تشير بإشارتك، <span className="accent">وتُسمَع.</span>
          </h1>
          <p className="lede">
            جِسر يقرأ حركة يديك على جهازك، يحوّلها إلى جملة عربية منطوقة، ويترجم ردّ السامع
            إلى حركة مرئية. لا حساب، ولا رفع للفيديو، ويعمل بلا إنترنت بعد التحميل الأول.
          </p>
          <div className="hero-actions">
            <button className="btn btn-primary" onClick={() => onNavigate("live")}>
              ابدأ محادثة
            </button>
            <button className="btn" onClick={() => onNavigate("dictionary")}>
              سجّل إشاراتك الأولى
            </button>
            <button className="btn btn-ghost" onClick={onRefresh}>
              تحديث الحالة
            </button>
          </div>
          {!hasMotion && (
            <div className="notice">
              <strong>قبل أي محادثة:</strong> النظام لا يخمّن. سجّل كل إشارة مرة أو مرتين من
              «القاموس والتسجيل» (٣ ثوانٍ لكل تسجيل)، وبعدها يتعرّف عليها فعلياً.
            </div>
          )}
        </div>

        <aside className="hero-panel">
          <div className="panel-head">
            <h2>حالة النظام</h2>
            <span className={`dot ${health ? "ok" : "bad"}`} />
          </div>
          <dl className="facts">
            <div>
              <dt>الإصدار</dt>
              <dd>{health?.version ?? "—"}</dd>
            </div>
            <div>
              <dt>الوضع</dt>
              <dd>{health ? "محلي أولاً" : "غير متاح"}</dd>
            </div>
            <div>
              <dt>كلمات القاموس</dt>
              <dd>{stats?.signs ?? "—"}</dd>
            </div>
            <div>
              <dt>كلمات فيها حركة مسجّلة</dt>
              <dd>{stats?.signs_with_templates ?? "—"}</dd>
            </div>
            <div>
              <dt>عدد التسجيلات</dt>
              <dd>{stats?.templates ?? "—"}</dd>
            </div>
            <div>
              <dt>أبعاد الميزة</dt>
              <dd>{health?.feature_dim ?? "—"}</dd>
            </div>
          </dl>
          <p className="hint">
            كل الأرقام أعلاه من قاعدة بياناتك المحلية. لا أرقام تجريبية ولا إحصاءات ملفّقة.
          </p>
        </aside>
      </section>

      <section className="steps">
        <h2>كيف يعمل فعلياً</h2>
        <div className="cards">
          <article className="card">
            <span className="step-no">١</span>
            <h3>تسجيل الإشارة</h3>
            <p>
              تقف أمام الكاميرا وتنفّذ الإشارة. يُستخرج مسار اليدين والجسد ويُحفظ في جهازك
              كقالب حركة — لا يخرج فيديو.
            </p>
          </article>
          <article className="card">
            <span className="step-no">٢</span>
            <h3>التعرّف</h3>
            <p>
              عند الإشارة لاحقاً، تُقارن الحركة بقوالبك بخوارزمية DTW. إن كانت الثقة منخفضة
              يظهر «غير معروف» ولا يُختلق معنى.
            </p>
          </article>
          <article className="card">
            <span className="step-no">٣</span>
            <h3>النطق والرد</h3>
            <p>
              تُنطق الجملة العربية، وردّ السامع يُعاد كحركة مرئية من التسجيلات نفسها. يمكنك
              قياس الأداء وتعديل العتبة.
            </p>
          </article>
        </div>
      </section>

      <section className="honesty">
        <div>
          <h2>ما هذا الشيء بالضبط؟</h2>
          <p>
            جِسر اليوم <strong>أساس بحثي وهندسي يعمل فعلاً</strong>: خط أنابيب كامل من الكاميرا
            إلى النص إلى الصوت إلى الحركة، مع تقييم صادق. ليس مترجماً عالَمياً للغة الإشارة، ولا
            يستطيع فهم مفردات لم تُسجَّل. الحدود موثّقة في
            <button className="linkish" onClick={() => onNavigate("settings")}> بطاقة النموذج</button>.
          </p>
        </div>
        <div className="honesty-grid">
          <div>
            <h4>يعمل الآن</h4>
            <ul>
              <li>كاميرا + تتبّع يدين وجسد على الجهاز</li>
              <li>تسجيل وتعرف على مفرداتك</li>
              <li>نطق عربي (صوت المتصفح)</li>
              <li>إعادة الحركة كأفاتار هيكلي</li>
            </ul>
          </div>
          <div>
            <h4>قيد التطوير</h4>
            <ul>
              <li>فصل إشارات متصلة بسرعة طبيعية</li>
              <li>ترجمة نحوية بين الإشارة والعربية</li>
              <li>تكيّف مع أشخاص جدد (few-shot)</li>
              <li>تحقق مجتمعي للحركات والمفردات</li>
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
