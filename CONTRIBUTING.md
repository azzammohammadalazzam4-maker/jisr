# المساهمة في JISR

## قبل أي Pull Request

1. `scripts\test.ps1` يجب أن يمر (٢٤ اختبار بايثون + فحص TypeScript).
2. لا تضف بيانات وهمية، ولا نتائج مختلقة، ولا شاشات تعرض أرقاماً غير محسوبة.
3. أي تغيير في تخطيط الميزات (١٠٥ قيمة) يجب أن يُطبَّق في `ai/jisr_ai/features.py`
   و`apps/web/src/lib/vision.ts` معاً، مع اختبار.
4. أي بيانات جديدة: تحقق من الترخيص والموافقة وفق `docs/DATASET_SCHEMA.md`.

## قواعد صارمة

- **لا فيديو يُرفع تلقائياً.** لا تُضف أي `upload` أو خدمة سحابية افتراضية.
- **لا ادعاء دقة** بلا بروتوكول مذكور في `docs/EVALUATION.md`.
- **لا `validated = true`** بلا مراجعة مُشيرين أصليين.
- **لا مفاتيح سرية** في الكود أو الأمثلة أو الاختبارات.

## أسلوب الكود

- Python: type hints، لا تبعيات ثقيلة في `ai/` (numpy فقط).
- TypeScript: `strict`، لا `any` غير مبرَّر.
- التعليقات تشرح «لماذا»، والحدود تُكتب صراحة لا تُخفى.

## الالتزامات (Commits)

```
feat(recognition): add banded DTW path normalisation
fix(camera): fall back to CPU when WebGL is unavailable
docs(limits): document 2D-only features
test(api): cover duplicate gloss conflict
```
