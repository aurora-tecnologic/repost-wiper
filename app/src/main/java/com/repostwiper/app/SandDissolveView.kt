package com.repostwiper.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View
import android.view.animation.DecelerateInterpolator
import kotlin.math.cos
import kotlin.math.sin
import kotlin.random.Random

/**
 * Vista ilustrativa del efecto de desintegración. No representa contenido real de TikTok:
 * se activa cuando el motor informa que un compartido se retiró correctamente.
 */
class SandDissolveView @JvmOverloads constructor(
    context: Context, attrs: AttributeSet? = null
) : View(context, attrs) {
    private data class Particle(val x: Float, val y: Float, val dx: Float, val dy: Float, val r: Float)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val particles = mutableListOf<Particle>()
    private var phase = 0f
    private var anim: ValueAnimator? = null
    private val card = RectF()

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0 || h <= 0) return

        paint.color = 0xFFF3F5FC.toInt()
        canvas.drawRoundRect(0f, 0f, w, h, 22f, 22f, paint)

        if (particles.isEmpty()) {
            paint.color = 0xFF273454.toInt()
            canvas.drawRoundRect(14f, 18f, w - 14f, h - 18f, 18f, 18f, paint)
            paint.color = 0xFFC8F27A.toInt()
            canvas.drawCircle(42f, h / 2, 17f, paint)
            paint.color = 0xFFFFFFFF.toInt()
            paint.textSize = 13f
            paint.isFakeBoldText = true
            canvas.drawText("Compartido de ejemplo", 70f, h / 2 - 2f, paint)
            paint.isFakeBoldText = false
            paint.color = 0xFFB9C4E1.toInt()
            paint.textSize = 10f
            canvas.drawText("Listo para desaparecer", 70f, h / 2 + 16f, paint)
            return
        }

        particles.forEach { p ->
            val x = p.x + p.dx * phase
            val y = p.y + p.dy * phase + 22f * phase * phase
            val alpha = (255 * (1f - phase)).toInt().coerceIn(0, 255)
            paint.color = (alpha shl 24) or 0x00C8F27A
            canvas.drawCircle(x, y, (p.r * (1f - phase * .35f)).coerceAtLeast(.4f), paint)
        }
        if (phase >= 1f) {
            particles.clear()
            invalidate()
        }
    }

    fun playDissolve() {
        val w = width.toFloat().coerceAtLeast(1f)
        val h = height.toFloat().coerceAtLeast(1f)
        particles.clear()
        val random = Random(System.nanoTime())
        val left = 14f
        val top = 18f
        val right = w - 14f
        val bottom = h - 18f
        repeat(180) {
            val x = left + random.nextFloat() * (right - left)
            val y = top + random.nextFloat() * (bottom - top)
            val angle = random.nextFloat() * 6.28318f
            val speed = 12f + random.nextFloat() * 65f
            particles += Particle(x, y, cos(angle) * speed, sin(angle) * speed - 12f, 1.2f + random.nextFloat() * 2.5f)
        }
        anim?.cancel()
        anim = ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 1050
            interpolator = DecelerateInterpolator()
            addUpdateListener {
                phase = it.animatedValue as Float
                invalidate()
            }
            start()
        }
    }
}
