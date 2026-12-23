import Foundation
import StoreKit

@MainActor private final class Plans {
    static let shared = Plans()
    let ids = ["com.ofirasp.guitarlab.pro.monthly", "com.ofirasp.guitarlab.pro.yearly"]
    var products = [Product]()
    var yearlyTrial = false
    var busy = false
    var loading = false
    var revision = 0
    var active = ""
    var message = ""

    init() {
        Task {
            for await result in Transaction.updates {
                guard case .verified(let transaction) = result, ids.contains(transaction.productID) else { continue }
                await refresh()
                await transaction.finish()
            }
        }
        Task {
            for await result in Transaction.unfinished {
                guard case .verified(let transaction) = result, ids.contains(transaction.productID) else { continue }
                await refresh()
                await transaction.finish()
            }
        }
    }

    private func eligibleForTrial(_ product: Product) async -> Bool {
        guard product.id == ids[1], let subscription = product.subscription else { return false }
        let offer = subscription.introductoryOffer
        let eligible = await subscription.isEligibleForIntroOffer
        let valid = offer.map {
            $0.paymentMode == .freeTrial && $0.periodCount == 1 &&
            (($0.period.unit == .week && $0.period.value == 1) ||
             ($0.period.unit == .day && $0.period.value == 7))
        } ?? false
        return valid && eligible
    }

    func publish(_ check: Int32 = 0) {
        var prices = [String:String]()
        for product in products { prices[product.id] = product.displayPrice }
        var state: [String:Any] = ["active":active, "monthly":prices[ids[0]] ?? "",
            "yearly":prices[ids[1]] ?? "", "busy":busy, "loading":loading, "message":message, "check":check]
        state["yearlyTrial"] = yearlyTrial && active.isEmpty && !loading
        if let annual = products.first(where: { $0.id == ids[1] }), annual.price > 0 {
            state["monthlyEquivalent"] = (annual.price / 12).formatted(annual.priceFormatStyle)
            if let month = products.first(where: { $0.id == ids[0] }), month.price > 0,
               month.priceFormatStyle.currencyCode == annual.priceFormatStyle.currencyCode {
                let fullYear = month.price * 12
                var discount = (fullYear - annual.price) * 100 / fullYear
                var rounded = Decimal()
                NSDecimalRound(&rounded, &discount, 0, .down)
                let percent = NSDecimalNumber(decimal: rounded).intValue
                if percent > 0 { state["savingPercent"] = percent }
            }
        }
        guard let data = try? JSONSerialization.data(withJSONObject:state),
              let text = String(data:data, encoding:.utf8) else { return }
        NotificationCenter.default.post(name:Notification.Name("GLPlanState"), object:text as NSString)
    }

    func refresh(_ check:Int32 = 0) async {
        revision += 1
        let ticket = revision
        var plan = ""
        for await result in Transaction.currentEntitlements {
            guard case .verified(let t) = result, t.revocationDate == nil, !t.isUpgraded,
                  t.productType == .autoRenewable, let index = ids.firstIndex(of:t.productID) else { continue }
            plan = index == 0 ? "monthly" : "yearly"
        }
        if ticket == revision { active = plan }
        else if check != 0 { await refresh(check); return }
        publish(check)
    }

    func run(_ action:Int32) async {
        if action > 4 { await refresh(action); return }
        if action == 0 { await refresh(); return }
        guard !busy else { return }
        if action == 1 {
            guard !loading else { return }
            yearlyTrial = false
            loading = true
            message = ""
            publish()
            defer { loading = false; publish() }
            do {
                let options = try await Product.products(for:ids)
                products = options.filter { product in
                    guard let period = product.subscription?.subscriptionPeriod else { return false }
                    return product.type == .autoRenewable && period.value == 1 &&
                        period.unit == (product.id == ids[0] ? .month : .year)
                }
                if let annual = products.first(where: { $0.id == ids[1] }) {
                    // Show localized prices while StoreKit checks introductory eligibility.
                    publish()
                    yearlyTrial = await eligibleForTrial(annual)
                }
            } catch { products = [] }
            return
        }
        busy = true
        message = ""
        publish()
        defer { busy = false; publish() }
        do {
            if action == 4 {
                try await AppStore.sync()
                await refresh()
                message = active.isEmpty ? "No active Pro subscription found." : "Pro restored."
                return
            }
            guard (2...3).contains(action), let product = products.first(where:{$0.id == ids[Int(action)-2]}) else { return }
            if action == 3 && yearlyTrial {
                guard let current = try await Product.products(for: [ids[1]]).first,
                      current.displayPrice == product.displayPrice, await eligibleForTrial(current) else {
                    yearlyTrial = false
                    products = []
                    message = "The offer changed. Tap Retry to refresh prices."
                    return
                }
            }
            switch try await product.purchase() {
            case .success(.verified(let transaction)):
                guard transaction.productID == product.id else { return }
                await refresh()
                yearlyTrial = false
                await transaction.finish()
                if active.isEmpty { message = "Purchase received. Try Restore purchases to check access." }
            case .success(.unverified(_, _)): message = "Apple couldn’t verify this purchase. Try Restore purchases."
            case .pending: message = "Waiting for purchase approval."
            case .userCancelled: break
            @unknown default: message = "Check your subscription with Apple."
            }
        } catch {
            message = action == 4 ? "Couldn’t restore purchases. Please try again." : "Couldn’t complete the purchase. Please try again."
        }
    }
}

@_cdecl("GLPlanCommand")
public func GLPlanCommand(_ action:Int32) {
    Task { @MainActor in await Plans.shared.run(action) }
}
