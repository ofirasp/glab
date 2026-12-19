namespace GuitarLab.Mobile;

// Streaming YIN pitch estimator. Average adjacent samples before decimation.
// One result every ~64 ms, independent of iOS audio buffer boundaries.
public sealed class GuitarPitch
{
    readonly int stride;
    readonly double rate;
    readonly double[] samples, difference;
    int count, partial;
    double sum;

    public GuitarPitch(double sampleRate)
    {
        stride = Math.Max(1, (int)(sampleRate / 12000));
        rate = sampleRate / stride;
        samples = new double[(int)(rate * .064)];
        difference = new double[(int)(rate / 70) + 2];
    }

    public void Feed(ReadOnlySpan<float> input, Action<double> report)
    {
        foreach (float value in input)
        {
            sum += value;
            if (++partial < stride) continue;
            samples[count++] = sum / stride;
            partial = 0;
            sum = 0;
            if (count != samples.Length) continue;
            count = 0;
            report(Detect());
        }
    }

    double Detect()
    {
        double energy = 0;
        foreach (double x in samples) energy += x*x;
        if (energy < samples.Length * .000001) return 0;
        double total = 0;
        int length = samples.Length - difference.Length;
        for (int lag = 1; lag < difference.Length; lag++)
        {
            double d = 0;
            for (int i = 0; i < length; i++)
            {
                double delta = samples[i] - samples[i + lag];
                d += delta * delta;
            }
            total += d;
            difference[lag] = total > 0 ? d * lag / total : 1;
            int k = lag - 1;
            if (k < rate / 1500) continue;
            double a = difference[k-1], b = difference[k], c = difference[lag];
            if (b >= .16 || b >= a || b > c) continue;
            return rate / (k + .5 * (a-c) / (a-2*b+c));
        }
        return 0;
    }
}
